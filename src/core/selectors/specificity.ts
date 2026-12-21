import { splitSelectorList } from "./selectorParsing";

export type Specificity = [ number, number, number ];

const zero: Specificity = [ 0, 0, 0 ];
const identifierCharacter = /[\w-]/;
const hexEscape = /^[\da-f]{1,6}\s?/i;
const legacyPseudoElements = [ "before", "after", "first-line", "first-letter" ];
const forgivingLists = [ "is", "not", "has", "matches", "-webkit-any", "-moz-any" ];
const nthWithSelector = [ "nth-child", "nth-last-child" ];
const hostFunctions = [ "host", "host-context", "slotted" ];

const add = ( first: Specificity, second: Specificity ): Specificity => [
	first[0] + second[0],
	first[1] + second[1],
	first[2] + second[2]
];

export const compareSpecificity = ( first: Specificity, second: Specificity ) =>
	first[0] - second[0] || first[1] - second[1] || first[2] - second[2];

const isIdentifierCharacter = ( character: string ) =>
	identifierCharacter.test( character ) || character.charCodeAt( 0 ) > 127;

const endOfEscape = ( text: string, backslash: number ) => {
	const hex = hexEscape.exec( text.slice( backslash + 1, backslash + 8 ) );
	return backslash + 1 + ( hex ? hex[0].length : 1 );
};

const endOfIdentifier = ( text: string, start: number ) => {
	let index = start;
	while ( index < text.length ) {
		const character = text.charAt( index );
		if ( character === "\\" ) index = endOfEscape( text, index );
		else if ( isIdentifierCharacter( character ) ) index++;
		else break;
	}
	return index;
};

const endOfGroup = ( text: string, start: number, open: string, close: string ) => {
	let depth = 0;
	let quote: string | null = null;
	for ( let index = start; index < text.length; index++ ) {
		const character = text.charAt( index );
		if ( character === "\\" ) index++;
		else if ( quote ) {
			if ( character === quote ) quote = null;
		} else if ( character === "\"" || character === "'" ) quote = character;
		else if ( character === open ) depth++;
		else if ( character === close && --depth === 0 ) return index + 1;
	}
	return text.length;
};

const highestOf = ( selectorList: string ) =>
	splitSelectorList( selectorList ).map( specificityOf ).reduce(
		( highest, next ) => ( compareSpecificity( next, highest ) > 0 ? next : highest ),
		zero
	);

const ofNth = ( argument: string ): Specificity => {
	const ofIndex = argument.search( /\sof\s/ );
	return ofIndex === -1 ? zero : highestOf( argument.slice( ofIndex + 4 ) );
};

const ofPseudoClass = ( name: string, argument: string | null ): Specificity => {
	if ( argument === null ) {
		return legacyPseudoElements.includes( name ) ? [ 0, 0, 1 ] : [ 0, 1, 0 ];
	}
	if ( name === "where" ) return zero;
	if ( forgivingLists.includes( name ) ) return highestOf( argument );
	if ( nthWithSelector.includes( name ) ) return add( [ 0, 1, 0 ], ofNth( argument ) );
	if ( hostFunctions.includes( name ) ) return add( [ 0, 1, 0 ], highestOf( argument ) );
	return [ 0, 1, 0 ];
};

const ofPseudoElement = ( name: string, argument: string | null ): Specificity =>
	argument !== null && hostFunctions.includes( name )
		? add( [ 0, 0, 1 ], highestOf( argument ) )
		: [ 0, 0, 1 ];

export const specificityOf = ( selector: string ): Specificity => {
	let total = zero;
	let index = 0;
	const readFunction = ( start: number ) => {
		const nameEnd = endOfIdentifier( selector, start );
		const name = selector.slice( start, nameEnd ).toLowerCase();
		if ( selector.charAt( nameEnd ) !== "(" ) return { name, argument: null, end: nameEnd };
		const end = endOfGroup( selector, nameEnd, "(", ")" );
		return { name, argument: selector.slice( nameEnd + 1, end - 1 ), end };
	};
	while ( index < selector.length ) {
		const character = selector.charAt( index );
		if ( character === "#" ) {
			total = add( total, [ 1, 0, 0 ] );
			index = endOfIdentifier( selector, index + 1 );
		} else if ( character === "." ) {
			total = add( total, [ 0, 1, 0 ] );
			index = endOfIdentifier( selector, index + 1 );
		} else if ( character === "[" ) {
			total = add( total, [ 0, 1, 0 ] );
			index = endOfGroup( selector, index, "[", "]" );
		} else if ( character === ":" && selector.charAt( index + 1 ) === ":" ) {
			const { name, argument, end } = readFunction( index + 2 );
			total = add( total, ofPseudoElement( name, argument ) );
			index = end;
		} else if ( character === ":" ) {
			const { name, argument, end } = readFunction( index + 1 );
			total = add( total, ofPseudoClass( name, argument ) );
			index = end;
		} else if ( character === "\\" || isIdentifierCharacter( character ) ) {
			const end = endOfIdentifier( selector, index );
			if ( selector.charAt( end ) === "|" ) index = end + 1;
			else {
				total = add( total, [ 0, 0, 1 ] );
				index = end;
			}
		} else index++;
	}
	return total;
};

const matches = ( element: Element, selector: string ) => {
	try {
		return element.matches( selector );
	} catch {
		return false;
	}
};

export const matchedSpecificity = ( element: Element, selectorList: string ) => {
	let highest: Specificity | null = null;
	for ( const selector of splitSelectorList( selectorList ) ) {
		if ( !matches( element, selector ) ) continue;
		const specificity = specificityOf( selector );
		if ( !highest || compareSpecificity( specificity, highest ) > 0 ) highest = specificity;
	}
	return highest;
};
