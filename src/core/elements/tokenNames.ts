import type { TokenNames, TokenProperty } from "../../shared/properties";
import { tokenProperties } from "../../shared/properties";
import type { Cascade } from "../styles/winningDeclaration";
import { utilityNamesOfClass } from "../tokens/utilities";

const declaredFor: Record<TokenProperty, string[]> = {
	"background-color": [ "background", "background-color" ],
	"border-color": [ "border", "border-color" ],
	color: [ "color" ],
	"font-size": [ "font", "font-size" ],
	"border-radius": [ "border-radius" ]
};
const inheritedProperties: TokenProperty[] = [ "color", "font-size" ];
const sideWords = /-(top|right|bottom|left|block|inline|start|end)(?=-|$)/g;
const variableReference = /var\(\s*(--[\w-]+)/g;
const maxAliasDepth = 8;

const withoutSides = ( property: string ) => property.replace( sideWords, "" );

const referencesIn = ( value: string ) =>
	[ ...value.matchAll( variableReference ) ].flatMap( (
		[ , name ]
	) => ( name ? [ name ] : [] ) );

const withAliases = ( cascade: Cascade, element: Element, names: string[] ) => {
	const ordered: string[] = [];
	const visit = ( name: string, depth: number ) => {
		if ( ordered.includes( name ) || depth > maxAliasDepth ) return;
		ordered.push( name );
		const declared = cascade.declarationFor( element, name );
		if ( declared ) {
			referencesIn( declared.value ).forEach( ( alias ) => visit( alias, depth + 1 ) );
		}
	};
	names.forEach( ( name ) => visit( name, 0 ) );
	return ordered;
};

const utilityNamesOf = ( element: Element, property: TokenProperty ) => {
	const inherits = inheritedProperties.includes( property );
	for ( let current: Element | null = element; current; current = current.parentElement ) {
		const names = [ ...current.classList ].flatMap( ( className ) =>
			utilityNamesOfClass( className ).flatMap( ( utility ) =>
				utility.property === property ? [ utility.name ] : []
			)
		);
		if ( names.length > 0 || !inherits ) return names;
	}
	return [];
};

const variableNamesOf = ( element: Element, property: TokenProperty, cascade: Cascade ) => {
	const wants = ( declared: string ) =>
		declaredFor[property].includes( withoutSides( declared ) );
	const winner = inheritedProperties.includes( property )
		? cascade.inheritedWinner( element, wants )
		: cascade.winnerOn( element, wants );
	return winner ? withAliases( cascade, winner.element, referencesIn( winner.value ) ) : [];
};

export const tokenNamesOf = ( element: Element, cascade: Cascade | null ): TokenNames =>
	Object.fromEntries( tokenProperties.flatMap( ( property ) => {
		const names = [
			...( cascade ? variableNamesOf( element, property, cascade ) : [] ),
			...utilityNamesOf( element, property )
		];
		return names.length > 0 ? [ [ property, names ] ] : [];
	} ) );
