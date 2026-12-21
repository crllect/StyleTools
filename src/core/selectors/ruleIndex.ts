import { parseComplexSelector, splitSelectorList } from "./selectorParsing";

const anyKey = "*";
const hexEscape = /^[\da-f]{1,6}\s?/i;
const identifierCharacter = /[\w-]/;

const readIdentifier = ( text: string, start: number ) => {
	let name = "";
	let index = start;
	while ( index < text.length ) {
		const character = text.charAt( index );
		if ( character === "\\" ) {
			const hex = hexEscape.exec( text.slice( index + 1 ) );
			name += hex ? String.fromCodePoint( parseInt( hex[0], 16 ) ) : text.charAt( index + 1 );
			index += hex ? 1 + hex[0].length : 2;
		} else if ( identifierCharacter.test( character ) || character.charCodeAt( 0 ) > 127 ) {
			name += character;
			index++;
		} else {
			break;
		}
	}
	return { name, end: index };
};

const keyOfCompound = ( compound: string ) => {
	let tag: string | null = null;
	let className: string | null = null;
	let depth = 0;
	let index = 0;
	while ( index < compound.length ) {
		const character = compound.charAt( index );
		if ( character === "\\" && depth > 0 ) {
			index += 2;
		} else if ( character === "(" || character === "[" ) {
			depth++;
			index++;
		} else if ( character === ")" || character === "]" ) {
			depth--;
			index++;
		} else if ( depth > 0 ) {
			index++;
		} else if ( character === "#" ) {
			const { name } = readIdentifier( compound, index + 1 );
			if ( name ) return `#${name}`;
			index++;
		} else if ( character === "." ) {
			const { name, end } = readIdentifier( compound, index + 1 );
			className ??= name ? `.${name}` : null;
			index = Math.max( end, index + 1 );
		} else if ( index === 0 && /[a-z_\\]/i.test( character ) ) {
			const { name, end } = readIdentifier( compound, 0 );
			tag = compound.charAt( end ) === "|" ? null : name.toLowerCase();
			index = Math.max( end, 1 );
		} else {
			index++;
		}
	}
	return className ?? tag ?? anyKey;
};

const keysOfSelector = ( selector: string ) =>
	splitSelectorList( selector ).map( ( complex ) =>
		keyOfCompound( parseComplexSelector( complex ).compounds.at( -1 ) ?? "" )
	);

const keysOfElement = ( element: Element ) => [
	anyKey,
	element.localName.toLowerCase(),
	...( element.id ? [ `#${element.id}` ] : [] ),
	...[ ...element.classList ].map( ( name ) => `.${name}` )
];

export const createRuleIndex = <Item>( items: Item[], selectorOf: ( item: Item ) => string ) => {
	const byKey = new Map<string, number[]>();
	items.forEach( ( item, position ) => {
		for ( const key of new Set( keysOfSelector( selectorOf( item ) ) ) ) {
			const bucket = byKey.get( key );
			if ( bucket ) bucket.push( position );
			else byKey.set( key, [ position ] );
		}
	} );
	return ( element: Element ): Item[] => {
		const positions = new Set(
			keysOfElement( element ).flatMap( ( key ) => byKey.get( key ) ?? [] )
		);
		return [ ...positions ].sort( ( a, b ) => a - b ).flatMap( ( position ) => {
			const item = items[position];
			return item === undefined ? [] : [ item ];
		} );
	};
};
