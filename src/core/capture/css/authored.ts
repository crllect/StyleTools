import { createRuleIndex } from "../../selectors/ruleIndex";
import { loosenSelector, matchesLoosened, splitSelectorList } from "../../selectors/selectorParsing";
import type { Specificity } from "../../selectors/specificity";
import { specificityOf } from "../../selectors/specificity";
import { splitAtTopLevel } from "../../styles/cssText";
import type { WalkedRule } from "../../styles/styleSheets";
import { styleOf } from "../../styles/styleSheets";
import { declarationsIn } from "./tokenize";

export type Authored = {
	isComplete: boolean;
	declared: ( element: Element, pseudoElement?: string ) => ReadonlyMap<string, string>;
	stateDeclared: ( element: Element ) => ReadonlyMap<string, ReadonlySet<string>>;
	has: ( element: Element, property: string, pseudoElement?: string ) => boolean;
};

type Declaration = { property: string; value: string; isImportant: boolean };

type AuthoredRule = {
	selector: string;
	pseudoElement: string;
	isState: boolean;
	isCertain: boolean;
	isLayered: boolean;
	specificity: Specificity;
	order: number;
	declarations: Declaration[];
};

type Resolution = {
	physical: ( property: string ) => string;
	values: Map<string, string>;
	possible: Set<string>;
	inStates: Map<string, Set<string>>;
};

type Rank = readonly number[];

type ContextState = { applies: boolean; isCertain: boolean; isLayered: boolean };

const trackedProperty =
	/^((min-|max-)?(width|height|inline-size|block-size)|inset(-(inline|block)(-start|-end)?)?|top|right|bottom|left|margin(-(top|right|bottom|left|inline|block)(-start|-end)?)?|position|z-index|order|float|clear|align-self|justify-self|grid-(row|column)-(start|end)|flex(-grow|-shrink|-basis)?|outline(-(color|style|width|offset))?|x|y|cx|cy|r|rx|ry|d|fill(-opacity|-rule)?|stroke(-.+)?|stop-(color|opacity)|flood-(color|opacity)|lighting-color|opacity|color|clip-path|clip-rule|mask(-.+)?|filter|marker(-.+)?|paint-order|vector-effect|shape-rendering|text-rendering|color-interpolation(-filters)?|font(-.+)?|letter-spacing|word-spacing|text-anchor|text-decoration|dominant-baseline|alignment-baseline|baseline-shift|transform(-origin|-box)?|translate|rotate|scale|background-color|display|visibility|overflow|cursor|pointer-events|image-rendering|mix-blend-mode|isolation)$/;

export const isTrackedProperty = ( property: string ) => trackedProperty.test( property );

const shorthandLonghands: Record<string, string[]> = {
	inset: [ "top", "right", "bottom", "left" ],
	"inset-inline": [ "inset-inline-start", "inset-inline-end" ],
	"inset-block": [ "inset-block-start", "inset-block-end" ],
	margin: [ "margin-top", "margin-right", "margin-bottom", "margin-left" ],
	"margin-inline": [ "margin-inline-start", "margin-inline-end" ],
	"margin-block": [ "margin-block-start", "margin-block-end" ],
	flex: [ "flex-grow", "flex-shrink", "flex-basis" ],
	outline: [ "outline-color", "outline-style", "outline-width" ]
};

const opposite: Record<string, string> = {
	top: "bottom",
	bottom: "top",
	left: "right",
	right: "left"
};

const logicalSizes = /^(min-|max-)?(inline|block)-size$/;
const logicalSide = /^(inset|margin)-(inline|block)-(start|end)$/;

export const physicalPropertyOf = ( property: string, writingMode: string, direction: string ) => {
	const isVertical = !writingMode.startsWith( "horizontal" );
	const size = logicalSizes.exec( property );
	if ( size ) {
		const isWidth = ( size[2] === "inline" ) !== isVertical;
		return `${size[1] ?? ""}${isWidth ? "width" : "height"}`;
	}
	const side = logicalSide.exec( property );
	if ( !side ) return property;
	const blockStart = !isVertical ? "top" : writingMode.endsWith( "lr" ) ? "left" : "right";
	const inlineStart = isVertical
		? direction === "rtl" ? "bottom" : "top"
		: direction === "rtl"
		? "right"
		: "left";
	const start = side[2] === "inline" ? inlineStart : blockStart;
	const physical = side[3] === "start" ? start : opposite[start] ?? start;
	return side[1] === "inset" ? physical : `margin-${physical}`;
};

const trailingPseudoElement = /(?:::?(before|after))$/i;
const otherPseudoElement = /::[\w-]+|:(first-line|first-letter)(?![\w-])/i;

const targetOf = ( complex: string ) => {
	const match = trailingPseudoElement.exec( complex );
	const base = match ? complex.slice( 0, match.index ) : complex;
	if ( otherPseudoElement.test( base ) ) return null;
	return { base: base || "*", pseudoElement: match ? `::${match[1]?.toLowerCase()}` : "" };
};

const contextStateOf = ( context: string[] ): ContextState => {
	let isCertain = true;
	let isLayered = false;
	for ( const prelude of context ) {
		if ( prelude.startsWith( "@layer" ) ) {
			isLayered = true;
		} else if ( prelude.startsWith( "@media" ) ) {
			const query = prelude.slice( "@media".length ).trim();
			if ( query && !matchMedia( query ).matches ) {
				return { applies: false, isCertain, isLayered };
			}
		} else if ( prelude.startsWith( "@supports" ) ) {
			const condition = prelude.slice( "@supports".length ).trim();
			if ( !CSS.supports( condition ) ) return { applies: false, isCertain, isLayered };
		} else if ( prelude.startsWith( "@starting-style" ) ) {
			return { applies: false, isCertain, isLayered };
		} else {
			isCertain = false;
		}
	}
	return { applies: true, isCertain, isLayered };
};

const importantFlag = /\s*!\s*important$/i;

const boxShorthands = new Set( [
	"inset",
	"inset-inline",
	"inset-block",
	"margin",
	"margin-inline",
	"margin-block"
] );

const longhandValuesOf = ( shorthand: string, value: string, count: number ) => {
	const words = splitAtTopLevel( value, ( character ) => character === " " ).parts.filter(
		Boolean
	);
	return boxShorthands.has( shorthand ) && words.length === count
		? words
		: Array.from( { length: count }, () => value );
};

const unlistedLonghandsOf = ( style: CSSStyleDeclaration, listed: Set<string> ) =>
	declarationsIn( style.cssText ).flatMap( ( { property, value } ): Declaration[] => {
		const shorthand = property.toLowerCase();
		const longhands = shorthandLonghands[shorthand];
		if ( !longhands || !value.includes( "var(" ) ) return [];
		const isImportant = importantFlag.test( value );
		const values = longhandValuesOf(
			shorthand,
			value.replace( importantFlag, "" ).trim(),
			longhands.length
		);
		return longhands.flatMap( ( longhand, index ) =>
			listed.has( longhand )
				? []
				: [ { property: longhand, value: values[index] ?? value, isImportant } ]
		);
	} );

const declarationsOfStyle = ( style: CSSStyleDeclaration ): Declaration[] => {
	const listed = [ ...style ]
		.filter( ( property ) => trackedProperty.test( property ) )
		.map( ( property ) => ( {
			property,
			value: ( style.getPropertyValue( property ) ?? "" ).trim(),
			isImportant: style.getPropertyPriority( property ) === "important"
		} ) )
		.filter( ( { value } ) => value !== "" );
	return [
		...listed,
		...unlistedLonghandsOf( style, new Set( listed.map( ( { property } ) => property ) ) )
	];
};

const tierOf = ( isImportant: boolean, isLayered: boolean, isInline: boolean ) => {
	if ( isInline ) return isImportant ? 5 : 2;
	if ( isImportant ) return isLayered ? 4 : 3;
	return isLayered ? 0 : 1;
};

const outranks = ( next: Rank, current: Rank | undefined ) => {
	if ( !current ) return true;
	for ( let index = 0; index < next.length; index++ ) {
		const difference = ( next[index] ?? 0 ) - ( current[index] ?? 0 );
		if ( difference !== 0 ) return difference > 0;
	}
	return true;
};

const inlineStyleOf = ( element: Element ) =>
	element instanceof HTMLElement || element instanceof SVGElement ? element.style : null;

const authoredRulesOf = ( rules: WalkedRule[] ) => {
	const contextStates = new Map<string, ContextState>();
	return rules.flatMap( ( { rule, selector, context }, order ): AuthoredRule[] => {
		const style = styleOf( rule );
		if ( !style || selector === null ) return [];
		const declarations = declarationsOfStyle( style );
		if ( declarations.length === 0 ) return [];
		const contextKey = context.join( "\n" );
		const state = contextStates.get( contextKey ) ?? contextStateOf( context );
		contextStates.set( contextKey, state );
		if ( !state.applies ) return [];
		return splitSelectorList( selector ).flatMap( ( complex ) => {
			const target = targetOf( complex );
			if ( !target ) return [];
			const loosened = loosenSelector( target.base );
			return [ {
				selector: loosened,
				pseudoElement: target.pseudoElement,
				isState: loosened !== target.base,
				isCertain: state.isCertain,
				isLayered: state.isLayered,
				specificity: specificityOf( complex ),
				order,
				declarations
			} ];
		} );
	} );
};

export const createAuthored = ( rules: WalkedRule[], isComplete: boolean ): Authored => {
	const authoredRules = authoredRulesOf( rules );
	const candidatesFor = createRuleIndex( authoredRules, ( { selector } ) => selector );
	const resolutions = new Map<Element, Map<string, Resolution>>();

	const resolve = ( element: Element, pseudoElement: string ): Resolution => {
		const known = resolutions.get( element )?.get( pseudoElement );
		if ( known ) return known;
		const style = getComputedStyle( element );
		const physical = ( property: string ) =>
			physicalPropertyOf( property, style.writingMode, style.direction );
		const resolution: Resolution = {
			physical,
			values: new Map(),
			possible: new Set(),
			inStates: new Map()
		};
		const ranks = new Map<string, Rank>();
		const offer = ( declaration: Declaration, rank: Rank ) => {
			const property = physical( declaration.property );
			resolution.possible.add( property );
			if ( !outranks( rank, ranks.get( property ) ) ) return;
			ranks.set( property, rank );
			resolution.values.set( property, declaration.value );
		};
		for ( const rule of candidatesFor( element ) ) {
			if (
				rule.pseudoElement !== pseudoElement || !matchesLoosened( element, rule.selector )
			) {
				continue;
			}
			for ( const declaration of rule.declarations ) {
				if ( rule.isState ) {
					const property = physical( declaration.property );
					const values = resolution.inStates.get( property ) ?? new Set<string>();
					values.add( declaration.value );
					resolution.inStates.set( property, values );
				} else if ( !rule.isCertain ) {
					resolution.possible.add( physical( declaration.property ) );
				} else {
					offer( declaration, [
						tierOf( declaration.isImportant, rule.isLayered, false ),
						...rule.specificity,
						rule.order
					] );
				}
			}
		}
		const inline = pseudoElement === "" ? inlineStyleOf( element ) : null;
		if ( inline ) {
			for ( const declaration of declarationsOfStyle( inline ) ) {
				offer( declaration, [
					tierOf( declaration.isImportant, false, true ),
					0,
					0,
					0,
					0
				] );
			}
		}
		const byPseudoElement = resolutions.get( element ) ?? new Map<string, Resolution>();
		byPseudoElement.set( pseudoElement, resolution );
		resolutions.set( element, byPseudoElement );
		return resolution;
	};

	const has = ( element: Element, property: string, pseudoElement = "" ) => {
		const { physical, possible, inStates } = resolve( element, pseudoElement );
		const longhands = shorthandLonghands[property] ?? [ property ];
		return longhands.map( physical ).some( ( longhand ) =>
			possible.has( longhand ) || inStates.has( longhand )
		);
	};

	return {
		isComplete,
		declared: ( element, pseudoElement = "" ) => resolve( element, pseudoElement ).values,
		stateDeclared: ( element ) => resolve( element, "" ).inStates,
		has
	};
};

export const focusableSelector =
	"button, a[href], input, select, textarea, summary, [tabindex], [contenteditable]:not([contenteditable=\"false\"])";

const isZeroWidth = ( value: string | undefined ) =>
	value !== undefined && parseFloat( value ) === 0;

export const declaresOutline = ( authored: Authored, element: Element ) =>
	authored.has( element, "outline" );

export const suppressesOutline = ( authored: Authored, element: Element ) => {
	if ( !element.matches( focusableSelector ) ) return false;
	const style = getComputedStyle( element );
	if ( style.outlineStyle !== "none" && !isZeroWidth( style.outlineWidth ) ) return false;
	const declared = authored.declared( element );
	const inStates = authored.stateDeclared( element );
	const stateStyles = [ ...inStates.get( "outline-style" ) ?? [] ];
	const stateWidths = [ ...inStates.get( "outline-width" ) ?? [] ];
	const isRemoved = declared.get( "outline-style" ) === "none"
		|| isZeroWidth( declared.get( "outline-width" ) )
		|| stateStyles.includes( "none" )
		|| stateWidths.some( isZeroWidth );
	return isRemoved && stateStyles.every( ( value ) => value === "none" );
};
