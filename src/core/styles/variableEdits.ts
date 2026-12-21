import type { ElementAnchor } from "../../shared/elementAnchor";
import type { VariableEdit } from "../../shared/toolViews";
import { isVariableEdit } from "../../shared/toolViews";
import { anchorOf, findByAnchor, rootOfAnchor } from "../elements/elementAnchor";
import { allShadowRoots, containingShadowRoot } from "../frames/shadowRoots";
import { whenDocumentReady } from "../page/documentReady";
import type { PageStyles } from "./pageStyles";

export const editAttribute = "data-st-edit";

type Value = { id: string; name: string; value: string; before: string };

type Target = { anchor: ElementAnchor; element: WeakRef<Element> | null };

type Recovery = "marked" | "skipped" | "unfound" | "capped";

const documentStyleName = "variable-edits";
const shadowStyleName = "variable-edits-shadow";
const rootId = "root";
const maxMarksPerSecond = 20;
const markWindowMs = 1000;
const searchIntervalMs = 250;
const watchOptions: MutationObserverInit = {
	childList: true,
	subtree: true,
	attributes: true,
	attributeFilter: [ editAttribute ]
};

const keyOf = ( id: string, name: string ) => `${id}\u0000${name}`;

const newId = ( taken: ( id: string ) => boolean ): string => {
	const id = Math.random().toString( 36 ).slice( 2, 10 );
	return id && id !== rootId && !taken( id ) ? id : newId( taken );
};

const selectorOf = ( id: string ) => ( id === rootId ? ":root" : `[${editAttribute}="${id}"]` );

const ruleOf = ( id: string, values: Value[] ) =>
	`${selectorOf( id )} { ${
		values.map( ( { name, value } ) => `${name}: ${value} !important;` ).join( " " )
	} }`;

const cssOf = ( values: Value[] ) => {
	const byId = Map.groupBy( values, ( { id } ) => id );
	return [ ...byId ].map( ( [ id, grouped ] ) => ruleOf( id, grouped ) ).join( "\n" );
};

const valueOn = ( target: Element | "root", name: string ) =>
	getComputedStyle( target === "root" ? document.documentElement : target )
		.getPropertyValue( name )
		.trim();

const isMarked = ( element: Element | null, id: string ): element is Element =>
	element !== null && element.isConnected && element.getAttribute( editAttribute ) === id;

export type VariableEdits = ReturnType<typeof createVariableEdits>;

export const createVariableEdits = ( pageStyles: PageStyles, saved: unknown ) => {
	const savedEdits = Array.isArray( saved ) ? saved.filter( isVariableEdit ) : [];
	const values = new Map<string, Value>(
		savedEdits.map( ( { id, name, value, before } ) => [
			keyOf( id, name ),
			{ id, name, value, before }
		] )
	);
	const targets = new Map<string, Target>(
		savedEdits.flatMap( ( { id, target } ) =>
			target === "root" ? [] : [ [ id, { anchor: target, element: null } ] as const ]
		)
	);
	const markTimes: number[] = [];
	let lastSearch = Number.NEGATIVE_INFINITY;
	let isCheckScheduled = false;
	let retryTimer: ReturnType<typeof setTimeout> | null = null;
	let appliedShadowCss = "";

	const liveElementOf = ( id: string ) => targets.get( id )?.element?.deref() ?? null;

	const idOf = ( element: Element ) => {
		const id = element.getAttribute( editAttribute );
		return id && liveElementOf( id ) === element ? id : null;
	};

	const applyStyles = ( resyncsShadows = false ) => {
		const all = [ ...values.values() ];
		if ( all.length === 0 ) pageStyles.remove( documentStyleName );
		else pageStyles.set( documentStyleName, cssOf( all ) );
		const reachesShadows = [ ...targets.values() ].some( ( { anchor } ) =>
			anchor.hosts !== ""
		);
		const shadowCss = reachesShadows ? cssOf( all.filter( ( { id } ) => id !== rootId ) ) : "";
		if ( shadowCss === appliedShadowCss && !resyncsShadows ) return;
		appliedShadowCss = shadowCss;
		if ( shadowCss ) pageStyles.setInShadowRoots( shadowStyleName, () => shadowCss );
		else pageStyles.remove( shadowStyleName );
	};

	const observer = new MutationObserver( () => scheduleCheck() );

	const rootToWatch = ( id: string, { anchor }: Target ) => {
		const element = liveElementOf( id );
		return element?.isConnected ? containingShadowRoot( element ) : rootOfAnchor( anchor );
	};

	const watch = () => {
		observer.disconnect();
		if ( targets.size === 0 ) return;
		const roots = new Set<Node>( [ document ] );
		for ( const [ id, target ] of targets ) {
			const root = rootToWatch( id, target );
			if ( root ) roots.add( root );
		}
		roots.forEach( ( root ) => observer.observe( root, watchOptions ) );
	};

	const canMark = () => {
		const now = performance.now();
		while ( markTimes.length > 0 && now - ( markTimes[0] ?? 0 ) >= markWindowMs ) {
			markTimes.shift();
		}
		return markTimes.length < maxMarksPerSecond;
	};

	const mark = ( id: string, element: Element ) => {
		markTimes.push( performance.now() );
		element.setAttribute( editAttribute, id );
		targets.set( id, { anchor: anchorOf( element ), element: new WeakRef( element ) } );
	};

	const retryIn = ( delayMs: number ) => {
		if ( retryTimer !== null ) return;
		retryTimer = setTimeout( () => {
			retryTimer = null;
			check();
		}, delayMs );
	};

	const isClaimedByAnother = ( element: Element, id: string ) => {
		const claimed = element.getAttribute( editAttribute );
		return claimed !== null && claimed !== id && isMarked( liveElementOf( claimed ), claimed );
	};

	const recover = ( id: string, target: Target, canSearch: boolean ): Recovery => {
		const element = target.element?.deref() ?? null;
		if ( element?.isConnected && !isClaimedByAnother( element, id ) ) {
			mark( id, element );
			return "marked";
		}
		if ( !canSearch ) return "skipped";
		const found = findByAnchor( target.anchor );
		if ( found && !isClaimedByAnother( found, id ) ) {
			mark( id, found );
			return "marked";
		}
		targets.set( id, { anchor: target.anchor, element: null } );
		return "unfound";
	};

	const check = () => {
		isCheckScheduled = false;
		const lost = [ ...targets ].filter( ( [ id ] ) => !isMarked( liveElementOf( id ), id ) );
		if ( lost.length === 0 ) return;
		const sinceSearch = performance.now() - lastSearch;
		const canSearch = sinceSearch >= searchIntervalMs;
		const recoveries: Recovery[] = [];
		for ( const [ id, target ] of lost ) {
			if ( !canMark() ) {
				recoveries.push( "capped" );
				break;
			}
			recoveries.push( recover( id, target, canSearch ) );
		}
		if ( canSearch ) lastSearch = performance.now();
		applyStyles( recoveries.includes( "marked" ) );
		watch();
		if ( recoveries.includes( "capped" ) ) retryIn( markWindowMs );
		else if ( recoveries.includes( "skipped" ) ) retryIn( searchIntervalMs - sinceSearch );
	};

	const scheduleCheck = () => {
		if ( isCheckScheduled ) return;
		isCheckScheduled = true;
		queueMicrotask( check );
	};

	const idFor = ( target: Element | "root" ) => {
		if ( target === "root" ) return rootId;
		const known = idOf( target );
		if ( known ) return known;
		const id = newId( ( candidate ) => targets.has( candidate ) );
		mark( id, target );
		return id;
	};

	const forget = ( id: string ) => {
		liveElementOf( id )?.removeAttribute( editAttribute );
		targets.delete( id );
	};

	const set = ( target: Element | "root", name: string, value: string ) => {
		const id = idFor( target );
		const key = keyOf( id, name );
		const before = values.get( key )?.before ?? valueOn( target, name );
		values.set( key, { id, name, value, before } );
		applyStyles( target !== "root" && containingShadowRoot( target ) !== null );
		watch();
	};

	const revert = ( id: string, name: string ) => {
		if ( !values.delete( keyOf( id, name ) ) ) return;
		if ( id !== rootId && ![ ...values.values() ].some( ( value ) => value.id === id ) ) {
			forget( id );
		}
		applyStyles();
		watch();
	};

	const remove = ( target: Element | "root", name: string ) => {
		const id = target === "root" ? rootId : idOf( target );
		if ( id ) revert( id, name );
	};

	const has = ( element: Element, name: string ) => {
		const id = idOf( element );
		return id !== null && values.has( keyOf( id, name ) );
	};

	const list = (): VariableEdit[] =>
		[ ...values.values() ].flatMap( ( { id, name, value, before } ): VariableEdit[] => {
			if ( id === rootId ) return [ { id, target: "root", name, value, before } ];
			const target = targets.get( id );
			return target ? [ { id, target: target.anchor, name, value, before } ] : [];
		} );

	const elementOf = ( id: string ) => {
		const element = liveElementOf( id );
		return isMarked( element, id ) ? element : null;
	};

	const clearStrayMarks = () => {
		for ( const root of [ document, ...allShadowRoots() ] ) {
			root.querySelectorAll( `[${editAttribute}]` ).forEach( ( element ) =>
				element.removeAttribute( editAttribute )
			);
		}
	};

	const reset = () => {
		observer.disconnect();
		if ( retryTimer !== null ) clearTimeout( retryTimer );
		retryTimer = null;
		[ ...targets.keys() ].forEach( forget );
		values.clear();
		clearStrayMarks();
		applyStyles();
	};

	if ( values.size > 0 ) applyStyles();
	if ( targets.size > 0 ) {
		void whenDocumentReady().then( () => {
			watch();
			check();
		} );
	}

	return { set, remove, revert, has, list, elementOf, reset, saveState: list };
};
