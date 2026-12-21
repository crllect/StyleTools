import { markOwnSheet } from "../../core/styles/ownSheets";
import type { ScriptDriver } from "./scriptMotion";
import { attributeTrackPrefix, propertyNameOf, scriptValuesAt } from "./scriptMotion";

type Scope = Document | ShadowRoot;

type Override = {
	sheets: Map<Scope, CSSStyleSheet>;
	marked: Map<Element, string | null>;
	attributes: Map<Element, Map<string, string | null>>;
};

type PendingWrites = { flush: () => void; discardPending: () => void };

export const scrubAttribute = "data-st-scrub";

const lengthProperties = new Set( [ "cx", "cy", "r", "x", "y", "stroke-dashoffset" ] );
const cssGeometryOn: Record<string, string[]> = {
	cx: [ "circle", "ellipse" ],
	cy: [ "circle", "ellipse" ],
	r: [ "circle" ],
	x: [ "rect", "image", "foreignObject", "svg" ],
	y: [ "rect", "image", "foreignObject", "svg" ],
	d: [ "path" ]
};
const cssAttributes = new Set( [ "opacity", "fill", "stroke-dashoffset" ] );
const breaksOutOfRule = /[{}]/;
const importantSuffix = /\s*!important\s*$/i;
const unitlessNumber = /^[+-]?\d*\.?\d+(e[+-]?\d+)?$/i;

const quoted = ( text: string ) =>
	`"${text.replace( /["\\]/g, ( character ) => `\\${character}` )}"`;

export const cssValueForAttribute = ( localName: string, attribute: string, value: string ) => {
	const appliesAsCss = cssAttributes.has( attribute )
		|| ( cssGeometryOn[attribute]?.includes( localName ) ?? false );
	if ( !appliesAsCss ) return null;
	if ( attribute === "d" ) return `path(${quoted( value )})`;
	if ( lengthProperties.has( attribute ) && unitlessNumber.test( value.trim() ) ) {
		return `${value.trim()}px`;
	}
	return value;
};

const scopeOf = ( element: Element ): Scope => {
	const root = element.getRootNode();
	return root instanceof ShadowRoot ? root : document;
};

export const createScriptScrub = ( watch: PendingWrites ) => {
	const overrides = new Map<number, Override>();

	const removeSheets = ( override: Override ) => {
		for ( const [ scope, sheet ] of override.sheets ) {
			scope.adoptedStyleSheets = scope.adoptedStyleSheets.filter( ( adopted ) =>
				adopted !== sheet
			);
		}
		override.sheets.clear();
	};

	const restoreMarks = ( override: Override ) => {
		for ( const [ element, previous ] of override.marked ) {
			if ( previous === null ) element.removeAttribute( scrubAttribute );
			else element.setAttribute( scrubAttribute, previous );
		}
		override.marked.clear();
	};

	const restoreAttributes = ( override: Override ) => {
		for ( const [ element, attributes ] of override.attributes ) {
			for ( const [ name, previous ] of attributes ) {
				if ( previous === null ) element.removeAttribute( name );
				else element.setAttribute( name, previous );
			}
		}
		override.attributes.clear();
	};

	const writeAttribute = (
		override: Override,
		element: Element,
		name: string,
		value: string | null
	) => {
		const saved = override.attributes.get( element ) ?? new Map<string, string | null>();
		override.attributes.set( element, saved );
		if ( !saved.has( name ) ) saved.set( name, element.getAttribute( name ) );
		if ( value === null ) element.removeAttribute( name );
		else if ( element.getAttribute( name ) !== value ) element.setAttribute( name, value );
	};

	const declarationsFor = (
		override: Override,
		element: Element,
		values: Map<string, string | null>,
		canWriteAttributes: boolean
	) => {
		const declarations: string[] = [];
		for ( const [ track, value ] of values ) {
			const property = propertyNameOf( track );
			if ( value !== null && breaksOutOfRule.test( value ) ) continue;
			if ( !track.startsWith( attributeTrackPrefix ) ) {
				if ( value !== null ) {
					declarations.push(
						`${property}: ${value.replace( importantSuffix, "" )} !important;`
					);
				}
				continue;
			}
			const asCss = value === null
				? null
				: cssValueForAttribute( element.localName, property, value );
			if ( asCss !== null ) declarations.push( `${property}: ${asCss} !important;` );
			else if ( canWriteAttributes ) writeAttribute( override, element, property, value );
		}
		return declarations;
	};

	const override = ( driver: ScriptDriver, time: number, isFrozen: boolean ) => {
		watch.flush();
		const current = overrides.get( driver.id )
			?? { sheets: new Map(), marked: new Map(), attributes: new Map() };
		overrides.set( driver.id, current );
		const rulesByScope = new Map<Scope, string[]>();
		let index = 0;
		for ( const [ element, values ] of scriptValuesAt( driver, time ) ) {
			if ( !element.isConnected ) continue;
			const declarations = declarationsFor( current, element, values, isFrozen );
			if ( declarations.length === 0 ) continue;
			const mark = `${driver.id}-${index++}`;
			if ( !current.marked.has( element ) ) {
				current.marked.set( element, element.getAttribute( scrubAttribute ) );
			}
			element.setAttribute( scrubAttribute, mark );
			const scope = scopeOf( element );
			rulesByScope.set( scope, [
				...rulesByScope.get( scope ) ?? [],
				`[${scrubAttribute}="${mark}"] { ${declarations.join( " " )} }`
			] );
		}
		for ( const [ scope, rules ] of rulesByScope ) {
			let sheet = current.sheets.get( scope );
			if ( !sheet ) {
				sheet = markOwnSheet( new CSSStyleSheet() );
				current.sheets.set( scope, sheet );
				scope.adoptedStyleSheets = [ ...scope.adoptedStyleSheets, sheet ];
			}
			sheet.replaceSync( rules.join( "\n" ) );
		}
		for ( const [ scope, sheet ] of current.sheets ) {
			if ( !rulesByScope.has( scope ) ) sheet.replaceSync( "" );
		}
		watch.discardPending();
	};

	const release = ( driverId: number ) => {
		const current = overrides.get( driverId );
		if ( !current ) return;
		overrides.delete( driverId );
		watch.flush();
		removeSheets( current );
		restoreMarks( current );
		restoreAttributes( current );
		watch.discardPending();
	};

	const releaseAll = () => [ ...overrides.keys() ].forEach( release );

	return {
		override,
		release,
		releaseAll
	};
};
