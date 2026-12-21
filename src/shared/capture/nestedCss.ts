import type { ComponentCapture, ComponentState, StyleRule } from "./components";

const propertyOrder = [
	"display",
	"flex-direction",
	"flex-wrap",
	"flex",
	"flex-grow",
	"flex-shrink",
	"flex-basis",
	"order",
	"grid-template-columns",
	"grid-template-rows",
	"grid-template-areas",
	"grid-column",
	"grid-row",
	"grid-area",
	"align-content",
	"align-items",
	"align-self",
	"justify-content",
	"justify-items",
	"justify-self",
	"place-items",
	"place-content",
	"gap",
	"row-gap",
	"column-gap",
	"position",
	"inset",
	"top",
	"right",
	"bottom",
	"left",
	"z-index",
	"box-sizing",
	"width",
	"min-width",
	"max-width",
	"height",
	"min-height",
	"max-height",
	"aspect-ratio",
	"margin",
	"padding",
	"overflow",
	"border",
	"border-radius",
	"outline",
	"background",
	"box-shadow",
	"color",
	"color-scheme",
	"font",
	"font-family",
	"font-size",
	"font-weight",
	"font-style",
	"line-height",
	"letter-spacing",
	"text",
	"white-space",
	"word",
	"overflow-wrap",
	"vertical-align",
	"list-style",
	"opacity",
	"visibility",
	"appearance",
	"cursor",
	"pointer-events",
	"user-select",
	"transform",
	"filter",
	"backdrop-filter",
	"transition",
	"animation",
	"will-change"
];
const minShared = 3;
const minShareOfEach = 0.5;

const propertyOf = ( declaration: string ) =>
	declaration.slice( 0, declaration.indexOf( ":" ) ).trim();

const rankOf = ( property: string ) => {
	if ( property.startsWith( "--" ) ) return -1;
	const bare = property.replace( /^-(webkit|moz|ms)-/, "" );
	const exact = propertyOrder.indexOf( bare );
	if ( exact !== -1 ) return exact;
	const family = propertyOrder.findIndex( ( name ) => bare.startsWith( `${name}-` ) );
	return family === -1 ? propertyOrder.indexOf( "opacity" ) - 0.5 : family + 0.5;
};

const shorthandParts: Record<string, string[]> = {
	font: [ "line-height" ],
	inset: [ "top", "right", "bottom", "left" ],
	gap: [ "row-gap", "column-gap" ],
	"place-items": [ "align-items", "justify-items" ],
	"place-content": [ "align-content", "justify-content" ],
	"place-self": [ "align-self", "justify-self" ],
	"grid-area": [ "grid-row", "grid-column" ]
};

const bareOf = ( property: string ) => property.replace( /^-(webkit|moz|ms)-/, "" );

export const overlaps = ( first: string, second: string ) => {
	const a = bareOf( first );
	const b = bareOf( second );
	return a === b
		|| a.startsWith( `${b}-` )
		|| b.startsWith( `${a}-` )
		|| ( shorthandParts[a] ?? [] ).some( ( part ) => b === part || b.startsWith( `${part}-` ) )
		|| ( shorthandParts[b] ?? [] ).some( ( part ) => a === part || a.startsWith( `${part}-` ) );
};

export const orderedDeclarations = ( declarations: string[] ) => {
	const ranked = declarations
		.map( ( declaration, index ) => ( {
			declaration,
			index,
			rank: rankOf( propertyOf( declaration ) )
		} ) )
		.sort( ( a, b ) => a.rank - b.rank || a.index - b.index );
	const flipsOverlap = ranked.some( ( later, position ) =>
		ranked.slice( position + 1 ).some( ( earlier ) =>
			earlier.index < later.index
			&& overlaps( propertyOf( earlier.declaration ), propertyOf( later.declaration ) )
		)
	);
	return flipsOverlap ? declarations : ranked.map( ( { declaration } ) => declaration );
};

const indented = ( text: string ) =>
	text.split( "\n" ).map( ( line ) => line ? `\t${line}` : line ).join( "\n" );

export const nestedBlock = (
	selector: string,
	declarations: string[],
	children: string[] = []
) => {
	const body = [ orderedDeclarations( declarations ).join( "\n" ), ...children ]
		.filter( Boolean )
		.join( "\n\n" );
	return `${selector} {\n${indented( body )}\n}`;
};

type Group = { classes: string[]; declarations: string[] };

export type SharedGroups = { groups: Group[]; remaining: Map<string, string[]> };

type PairShare = { first: number; second: number; shared: number };

const shareableOf = ( declarations: string[] ) =>
	new Set(
		declarations.filter( ( declaration ) =>
			!declarations.some( ( other ) =>
				other !== declaration && overlaps( propertyOf( other ), propertyOf( declaration ) )
			)
		)
	);

const occurrencesOf = (
	declarations: string[],
	isEligible: ( declaration: string ) => boolean
) => {
	const occurrences = new Map<string, number>();
	for ( const declaration of declarations ) {
		if ( isEligible( declaration ) ) {
			occurrences.set( declaration, ( occurrences.get( declaration ) ?? 0 ) + 1 );
		}
	}
	return occurrences;
};

export const sharedGroupsOf = ( declarationsByClass: Map<string, string[]> ): SharedGroups => {
	const names = [ ...declarationsByClass.keys() ];
	const originals = names.map( ( name ) => declarationsByClass.get( name ) ?? [] );
	const remaining = new Map(
		names.map( ( name, index ) => [ name, [ ...originals[index] ?? [] ] ] )
	);
	const neededOf = originals.map( ( declarations ) =>
		Math.max( minShared, declarations.length * minShareOfEach )
	);
	const eligible = originals.map( ( declarations ) => {
		const shareable = shareableOf( declarations );
		return occurrencesOf( declarations, ( declaration ) => shareable.has( declaration ) );
	} );
	const holders = new Map<string, Set<number>>();
	eligible.forEach( ( occurrences, index ) => {
		for ( const declaration of occurrences.keys() ) {
			holders.set( declaration, ( holders.get( declaration ) ?? new Set() ).add( index ) );
		}
	} );
	const sharedByPair = new Map<number, number>();
	const pairKey = ( first: number, second: number ) =>
		Math.min( first, second ) * names.length + Math.max( first, second );
	const addShared = ( first: number, second: number, declaration: string, sign: 1 | -1 ) => {
		const key = pairKey( first, second );
		const amount = eligible[Math.min( first, second )]?.get( declaration ) ?? 0;
		const total = ( sharedByPair.get( key ) ?? 0 ) + sign * amount;
		if ( total === 0 ) sharedByPair.delete( key );
		else sharedByPair.set( key, total );
	};
	for ( const [ declaration, classes ] of holders ) {
		const ordered = [ ...classes ];
		ordered.forEach( ( first, position ) => {
			for ( const second of ordered.slice( position + 1 ) ) {
				addShared( first, second, declaration, 1 );
			}
		} );
	}
	const isWorthIt = ( classes: number[], shared: number ) =>
		classes.every( ( index ) => shared >= ( neededOf[index] ?? minShared ) );
	const bestPair = () => {
		let best: PairShare | null = null;
		for ( const [ key, shared ] of sharedByPair ) {
			const first = Math.floor( key / names.length );
			const second = key % names.length;
			if ( !isWorthIt( [ first, second ], shared ) ) continue;
			const isBetter = !best
				|| shared > best.shared
				|| ( shared === best.shared && key < pairKey( best.first, best.second ) );
			if ( isBetter ) best = { first, second, shared };
		}
		return best;
	};
	const declarationsOf = ( index: number ) => remaining.get( names[index] ?? "" ) ?? [];
	const widenedFrom = ( { first, second, shared }: PairShare, declarations: string[] ) =>
		[ ...holders.get( declarations[0] ?? "" ) ?? [] ]
			.filter( ( index ) =>
				index !== first
				&& index !== second
				&& declarations.every( ( declaration ) => eligible[index]?.has( declaration ) )
				&& isWorthIt( [ index ], shared )
			)
			.sort( ( a, b ) => a - b );
	const takeShared = ( members: number[], declarations: string[] ) => {
		const isMember = new Set( members );
		for ( const declaration of declarations ) {
			const holding = holders.get( declaration ) ?? new Set<number>();
			for ( const member of members ) {
				for ( const other of holding ) {
					if ( other === member || ( isMember.has( other ) && other < member ) ) continue;
					addShared( member, other, declaration, -1 );
				}
			}
			for ( const member of members ) {
				eligible[member]?.delete( declaration );
				holding.delete( member );
			}
		}
		const taken = new Set( declarations );
		for ( const member of members ) {
			remaining.set(
				names[member] ?? "",
				declarationsOf( member ).filter( ( declaration ) => !taken.has( declaration ) )
			);
		}
	};
	const groups: Group[] = [];
	for ( let pair = bestPair(); pair; pair = bestPair() ) {
		const { first, second } = pair;
		const declarations = declarationsOf( first ).filter( ( declaration ) =>
			eligible[first]?.has( declaration ) && eligible[second]?.has( declaration )
		);
		const distinct = [ ...new Set( declarations ) ];
		const members = [ first, second, ...widenedFrom( pair, distinct ) ];
		takeShared( members, distinct );
		groups.push( { classes: members.map( ( index ) => names[index] ?? "" ), declarations } );
	}
	return { groups, remaining };
};

const isBase = ( rule: StyleRule ) =>
	rule.state === "default" && rule.pseudoElement === "" && !rule.selfState;

const suffixOf = ( { selfState = "", pseudoElement }: StyleRule ) => `${selfState}${pseudoElement}`;

export type NestedOptions = {
	selectorFor: ( state: ComponentState ) => string;
	rootVariables: string[];
	scopedCss: string[];
};

export const nestedRulesCss = (
	capture: ComponentCapture,
	{ selectorFor, rootVariables, scopedCss }: NestedOptions
) => {
	const root = capture.className;
	const withDeclarations = capture.rules.filter( ( rule ) => rule.declarations.length > 0 );
	const childNames = [
		...new Set(
			withDeclarations
				.filter( ( rule ) => rule.className !== root && rule.state === "default" )
				.map( ( rule ) => rule.className )
		)
	];
	const baseOf = ( name: string ) =>
		withDeclarations
			.filter( ( rule ) => rule.className === name && isBase( rule ) )
			.flatMap( ( rule ) => rule.declarations );
	const ownRulesOf = ( name: string ) =>
		withDeclarations
			.filter( ( rule ) =>
				rule.className === name && rule.state === "default" && !isBase( rule )
			)
			.map( ( rule ) => nestedBlock( `&${suffixOf( rule )}`, rule.declarations ) );
	const { groups, remaining } = sharedGroupsOf(
		new Map( childNames.map( ( name ) => [ name, baseOf( name ) ] ) )
	);
	const stateBlocks = withDeclarations
		.filter( ( rule ) => rule.state !== "default" )
		.map( ( rule ) =>
			nestedBlock(
				rule.className === root
					? `&${selectorFor( rule.state )}${suffixOf( rule )}`
					: `&${selectorFor( rule.state )} .${rule.className}${suffixOf( rule )}`,
				rule.declarations
			)
		);
	const variantBlocks = capture
		.variants
		.map( ( { modifier, declarations, parts } ) => ( {
			modifier,
			declarations,
			partBlocks: parts
				.filter( ( part ) => part.declarations.length > 0 )
				.map( ( part ) => nestedBlock( `.${part.className}`, part.declarations ) )
		} ) )
		.filter( ( { declarations, partBlocks } ) =>
			declarations.length > 0 || partBlocks.length > 0
		)
		.map( ( { modifier, declarations, partBlocks } ) =>
			nestedBlock( `&.${modifier}`, declarations, partBlocks )
		);
	const rootBlock = nestedBlock( `.${root}`, [ ...rootVariables, ...baseOf( root ) ], [
		...scopedCss,
		...ownRulesOf( root ),
		...variantBlocks,
		...groups.map( ( { classes, declarations } ) =>
			nestedBlock( classes.map( ( name ) => `.${name}` ).join( ",\n" ), declarations )
		),
		...childNames.flatMap( ( name ) => {
			const declarations = remaining.get( name ) ?? [];
			const own = ownRulesOf( name );
			return declarations.length === 0 && own.length === 0
				? []
				: [ nestedBlock( `.${name}`, declarations, own ) ];
		} ),
		...stateBlocks
	] );
	return [ capture.rootCss, rootBlock ].filter( Boolean ).join( "\n\n" );
};
