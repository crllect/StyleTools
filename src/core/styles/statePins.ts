import type { ComponentState } from "../../shared/capture/components";
import { flagsOnAncestors, flagsOnElement, forcedRulesCss, negatingRulesOf, rewriteSelectors, swapSheets, swapsFor } from "../capture/states/forceState";
import type { ForcedFlag } from "../capture/states/forcedSelectors";
import { forceAttribute, withNegatedStatesPinned } from "../capture/states/forcedSelectors";
import { allShadowRoots, parentAcrossShadows } from "../frames/shadowRoots";
import { markOwnSheet } from "./ownSheets";
import type { StyleSheetWalk, WalkedRule } from "./styleSheets";
import { walkStyleSheets } from "./styleSheets";

type Scope = Document | ShadowRoot;

type DisabledBefore = { disabled: boolean; ariaDisabled: string | null };

export type StatePins = ReturnType<typeof createStatePins>;

const ancestorsOf = ( element: Element ) => {
	const ancestors: Element[] = [];
	for (
		let current = parentAcrossShadows( element );
		current;
		current = parentAcrossShadows( current )
	) {
		ancestors.push( current );
	}
	return ancestors;
};

const deepMatches = ( selector: string ) => [
	...document.querySelectorAll( selector ),
	...allShadowRoots().flatMap( ( root ) => [ ...root.querySelectorAll( selector ) ] )
];

const deepActiveElement = () => {
	let active = document.activeElement;
	while ( active?.shadowRoot?.activeElement ) active = active.shadowRoot.activeElement;
	return active === document.body ? null : active;
};

const addFlags = (
	flags: Map<Element, Set<ForcedFlag>>,
	element: Element,
	added: ForcedFlag[]
) => {
	if ( added.length === 0 ) return;
	const set = flags.get( element ) ?? new Set<ForcedFlag>();
	added.forEach( ( flag ) => set.add( flag ) );
	flags.set( element, set );
};

export type PinFlags = Map<Element, Set<ForcedFlag>>;

export const mergeFlags = ( into: PinFlags, from: PinFlags ) => {
	for ( const [ element, set ] of from ) addFlags( into, element, [ ...set ] );
	return into;
};

export const flagsFor = ( element: Element, state: ComponentState ): PinFlags => {
	const flags: PinFlags = new Map();
	addFlags( flags, element, flagsOnElement[state] );
	ancestorsOf( element ).forEach( ( ancestor ) =>
		addFlags( flags, ancestor, flagsOnAncestors[state] )
	);
	return flags;
};

const liveFlags = () => {
	const flags = new Map<Element, Set<ForcedFlag>>();
	deepMatches( ":hover" ).forEach( ( element ) => addFlags( flags, element, [ "hover" ] ) );
	deepMatches( ":active" ).forEach( ( element ) => addFlags( flags, element, [ "active" ] ) );
	const focused = deepActiveElement();
	if ( focused ) {
		addFlags( flags, focused, [
			"focus",
			"focus-within",
			...( focused.matches( ":focus-visible" ) ? [ "focus-visible" as const ] : [] )
		] );
		ancestorsOf( focused ).forEach( ( ancestor ) =>
			addFlags( flags, ancestor, [ "focus-within" ] )
		);
	}
	return flags;
};

export const pinCssByScope = ( rules: WalkedRule[] ) => {
	const grouped = new Map<Scope, WalkedRule[]>();
	for ( const rule of rules ) {
		grouped.set( rule.root, [ ...grouped.get( rule.root ) ?? [], rule ] );
	}
	return new Map(
		[ ...grouped ].map( (
			[ scope, scopeRules ]
		) => [ scope, forcedRulesCss( scopeRules, () => true ) ] )
	);
};

const pinNegations = ( { rules, refetchedSheets }: StyleSheetWalk ) => {
	const copies = new Set<CSSStyleSheet | null>( refetchedSheets.map( ( { copy } ) => copy ) );
	const negating = negatingRulesOf( rules, () => true );
	const live = rewriteSelectors(
		negating.filter( ( rule ) => !copies.has( rule.parentStyleSheet ) ),
		withNegatedStatesPinned
	);
	const copyRewrites = rewriteSelectors(
		negating.filter( ( rule ) => copies.has( rule.parentStyleSheet ) ),
		withNegatedStatesPinned
	);
	let restoreSwaps = () => {};
	try {
		restoreSwaps = swapSheets( swapsFor( refetchedSheets, negating ), copyRewrites.rewritten );
	} finally {
		copyRewrites.restore();
	}
	return () => {
		restoreSwaps();
		live.restore();
	};
};

let pinRewriteOwners = 0;
let restorePinRewrites: (() => void) | null = null;

const acquirePinRewrites = ( walk: StyleSheetWalk ) => {
	pinRewriteOwners += 1;
	if ( pinRewriteOwners === 1 ) restorePinRewrites = pinNegations( walk );
	return () => {
		pinRewriteOwners -= 1;
		if ( pinRewriteOwners > 0 ) return;
		restorePinRewrites?.();
		restorePinRewrites = null;
	};
};

export const createStatePins = () => {
	const pins = new Map<Element, ComponentState>();
	const originals = new Map<Element, string | null>();
	const disabledBefore = new Map<Element, DisabledBefore>();
	const sheets = new Map<Scope, CSSStyleSheet>();
	let restoreNegations = () => {};
	let isPrepared = false;
	let frozen = new Map<Element, Set<ForcedFlag>>();
	let shown: PinFlags = new Map();
	let generation = 0;

	const wantedFlags = () => {
		const flags = mergeFlags( mergeFlags( new Map(), frozen ), shown );
		for ( const [ element, state ] of pins ) {
			if ( element.isConnected ) mergeFlags( flags, flagsFor( element, state ) );
		}
		return flags;
	};

	const restoreAttribute = ( element: Element, previous: string | null ) => {
		if ( previous === null ) element.removeAttribute( forceAttribute );
		else element.setAttribute( forceAttribute, previous );
	};

	const applyAttributes = () => {
		const wanted = wantedFlags();
		for ( const [ element, previous ] of originals ) {
			if ( wanted.has( element ) ) continue;
			restoreAttribute( element, previous );
			originals.delete( element );
		}
		for ( const [ element, flags ] of wanted ) {
			if ( !originals.has( element ) ) {
				originals.set(
					element,
					element.getAttribute( forceAttribute )
				);
			}
			element.setAttribute( forceAttribute, [ ...flags ].join( " " ) );
		}
		return wanted.size > 0;
	};

	const removeSheets = () => {
		restoreNegations();
		restoreNegations = () => {};
		isPrepared = false;
		for ( const [ scope, sheet ] of sheets ) {
			scope.adoptedStyleSheets = scope.adoptedStyleSheets.filter( ( adopted ) =>
				adopted !== sheet
			);
		}
		sheets.clear();
	};

	const refreshSheets = async ( isNeeded: boolean ) => {
		const current = ++generation;
		if ( !isNeeded ) {
			removeSheets();
			return;
		}
		if ( isPrepared ) return;
		const walk = await walkStyleSheets();
		if ( current !== generation ) return;
		for ( const [ scope, css ] of pinCssByScope( walk.rules ) ) {
			if ( !css ) continue;
			const sheet = markOwnSheet( new CSSStyleSheet() );
			sheet.replaceSync( css );
			scope.adoptedStyleSheets = [ ...scope.adoptedStyleSheets, sheet ];
			sheets.set( scope, sheet );
		}
		restoreNegations = acquirePinRewrites( walk );
		isPrepared = true;
	};

	const update = () => refreshSheets( applyAttributes() );

	const setDisabled = ( element: Element, disabled: boolean ) => {
		if ( disabled ) {
			disabledBefore.set( element, {
				disabled: element.hasAttribute( "disabled" ),
				ariaDisabled: element.getAttribute( "aria-disabled" )
			} );
			if ( "disabled" in element ) element.setAttribute( "disabled", "" );
			else element.setAttribute( "aria-disabled", "true" );
			return;
		}
		const before = disabledBefore.get( element );
		if ( !before ) return;
		disabledBefore.delete( element );
		if ( !before.disabled ) element.removeAttribute( "disabled" );
		if ( before.ariaDisabled === null ) element.removeAttribute( "aria-disabled" );
		else element.setAttribute( "aria-disabled", before.ariaDisabled );
	};

	const pin = ( element: Element, state: ComponentState ) => {
		if ( pins.get( element ) === "disabled" ) setDisabled( element, false );
		if ( state === "default" ) pins.delete( element );
		else pins.set( element, state );
		if ( state === "disabled" ) setDisabled( element, true );
		return update();
	};

	const clear = () => {
		for ( const element of disabledBefore.keys() ) setDisabled( element, false );
		pins.clear();
		frozen = new Map();
		shown = new Map();
		return update();
	};

	return {
		pin,
		stateOf: ( element: Element ): ComponentState => pins.get( element ) ?? "default",
		hasPins: () => pins.size > 0,
		entries: () =>
			[ ...pins ].flatMap( ( [ element, state ] ) =>
				element.isConnected ? [ { element, state } ] : []
			),
		freeze: () => {
			frozen = liveFlags();
			return update();
		},
		unfreeze: () => {
			frozen = new Map();
			return update();
		},
		prepare: () => refreshSheets( true ),
		show: ( flags: PinFlags ) => {
			shown = flags;
			applyAttributes();
		},
		clear
	};
};
