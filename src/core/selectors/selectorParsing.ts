import { splitAtTopLevel } from "../styles/cssText";

export type ComplexSelector = { compounds: string[]; combinators: string[] };

const statePseudoClasses = [
	"hover",
	"active",
	"focus-visible",
	"focus-within",
	"focus",
	"visited",
	"target",
	"checked",
	"indeterminate",
	"disabled",
	"enabled",
	"user-invalid",
	"user-valid",
	"invalid",
	"valid",
	"placeholder-shown",
	"popover-open",
	"open"
]
	.join( "|" );
const state = new RegExp( `:(?:${statePseudoClasses})(?![\\w-])`, "g" );
const pseudoElement = /::[\w-]+(?:\([^)]*\))?|:(?:before|after|first-line|first-letter)(?![\w-])/g;
const negation = /:not\(/i;
const alwaysMatching = ":is(*)";
const neverMatching = ":not(*)";
const combinatorCharacters = " \t\n>+~";

export const splitSelectorList = ( selectorList: string ) =>
	splitAtTopLevel( selectorList, ( character ) => character === "," )
		.parts
		.map( ( selector ) => selector.trim() )
		.filter( Boolean );

export const parseComplexSelector = ( selector: string ): ComplexSelector => {
	const { parts, separators } = splitAtTopLevel(
		selector.trim(),
		( character ) => combinatorCharacters.includes( character )
	);
	const compounds: string[] = [];
	const combinators: string[] = [];
	let pendingCombinator = "";
	parts.forEach( ( part, index ) => {
		if ( part ) {
			if ( compounds.length > 0 ) combinators.push( pendingCombinator.trim() || " " );
			compounds.push( part );
			pendingCombinator = "";
		}
		pendingCombinator += separators[index] ?? "";
	} );
	return { compounds, combinators };
};

export const suffixOf = ( { compounds, combinators }: ComplexSelector, firstCompound: number ) =>
	compounds
		.slice( firstCompound )
		.map( ( compound, offset ) => {
			const combinator = combinators[firstCompound + offset - 1] ?? " ";
			if ( offset === 0 ) return compound;
			return combinator === " " ? ` ${compound}` : ` ${combinator} ${compound}`;
		} )
		.join( "" );

const withoutStates = ( selector: string, isNegated: boolean ) =>
	selector
		.replace( pseudoElement, alwaysMatching )
		.replace( state, isNegated ? neverMatching : alwaysMatching );

const loosened = ( selector: string, isNegated: boolean ): string => {
	const negated = negation.exec( selector );
	if ( !negated ) return withoutStates( selector, isNegated );
	const opening = negated.index + negated[0].length;
	const rest = selector.slice( opening );
	const { parts, separators } = splitAtTopLevel( rest, ( character ) => character === ")" );
	const argument = parts[0] ?? "";
	const after = separators.length > 0 ? rest.slice( argument.length + 1 ) : "";
	return `${withoutStates( selector.slice( 0, negated.index ), isNegated )}${negated[0]}${
		loosened( argument, !isNegated )
	})${loosened( after, isNegated )}`;
};

export const loosenSelector = ( selector: string ) => loosened( selector, false );

export const matchesLoosened = ( element: Element, loosenedSelector: string ) => {
	try {
		return element.matches( loosenedSelector );
	} catch {
		return false;
	}
};

export const matchesWithin = ( root: Element, selector: string ) => {
	try {
		return root.matches( selector ) || root.querySelector( selector ) !== null;
	} catch {
		return false;
	}
};
