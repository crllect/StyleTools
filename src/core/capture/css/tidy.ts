import { splitAtTopLevel } from "../../styles/cssText";

const transitionDefaults: [ string, string ][] = [
	[ "transition-property", "all" ],
	[ "transition-duration", "0s" ],
	[ "transition-timing-function", "ease" ],
	[ "transition-delay", "0s" ],
	[ "transition-behavior", "normal" ]
];
const transitionLonghands = transitionDefaults.map( ( [ property ] ) => property );
const sides = [ "top", "right", "bottom", "left" ] as const;
const zeroLength = /^0(px|%)?$/;
const zeroPosition = /^(0(px|%)?\s*){1,2}$|^(left|0(px|%)?)\s+(top|0(px|%)?)$/;

const propertyOf = ( declaration: string ) =>
	declaration.slice( 0, declaration.indexOf( ":" ) ).trim();

const valueOf = ( declaration: string ) =>
	declaration.slice( declaration.indexOf( ":" ) + 1 ).replace( /;\s*$/, "" ).trim();

const listOf = ( value: string ) =>
	splitAtTopLevel( value, ( character ) => character === "," ).parts.map( ( part ) =>
		part.trim()
	);

const combinedTransitions = ( declarations: string[] ) => {
	const values = new Map(
		declarations
			.filter( ( declaration ) => transitionLonghands.includes( propertyOf( declaration ) ) )
			.map( ( declaration ) => [ propertyOf( declaration ), valueOf( declaration ) ] )
	);
	if ( !values.has( "transition-property" ) && !values.has( "transition-duration" ) ) {
		return declarations;
	}
	const lists = new Map(
		transitionDefaults.map( ( [ property, fallback ] ) => [
			property,
			listOf( values.get( property ) ?? fallback )
		] )
	);
	const properties = lists.get( "transition-property" ) ?? [ "all" ];
	const pick = ( property: string, index: number ) => {
		const list = lists.get( property ) ?? [];
		return list[index % Math.max( list.length, 1 )] ?? "";
	};
	const transitions = properties.map( ( name, index ) =>
		[
			name,
			pick( "transition-duration", index ),
			...transitionDefaults.slice( 2 ).flatMap( ( [ property, fallback ] ) => {
				const value = pick( property, index );
				return value === fallback ? [] : [ value ];
			} )
		]
			.join( " " )
	);
	const first = declarations.findIndex( ( declaration ) =>
		transitionLonghands.includes( propertyOf( declaration ) )
	);
	const kept = declarations.filter( ( declaration ) =>
		!transitionLonghands.includes( propertyOf( declaration ) )
	);
	kept.splice( first, 0, `transition: ${transitions.join( ", " )};` );
	return kept;
};

const transparent = /^(rgba\(0, 0, 0, 0\)|transparent)$/;

const defaultLayerParts = [
	/\s0% 0% \/ auto(?=\s|$)/g,
	/\s(repeat|scroll)(?=\s|$)/g,
	/\spadding-box border-box(?=\s|$)/g
];

const simplerLayer = ( layer: string, isLast: boolean ) => {
	let simpler = ` ${layer.trim()}`;
	for ( const pattern of defaultLayerParts ) simpler = simpler.replace( pattern, "" );
	if ( isLast ) {
		const words = splitAtTopLevel( simpler.trim(), ( character ) => character === " " ).parts;
		const color = words.at( -1 ) ?? "";
		if ( words.length > 1 && transparent.test( color ) ) words.pop();
		simpler = words.join( " " );
	}
	return simpler.trim();
};

const simplerBackground = ( value: string ) => {
	const layers = listOf( value );
	return layers
		.map( ( layer, index ) => simplerLayer( layer, index === layers.length - 1 ) )
		.join(
			", "
		);
};

const simplified = ( declaration: string ) => {
	const property = propertyOf( declaration );
	if ( property !== "background" ) return declaration;
	return `background: ${simplerBackground( valueOf( declaration ) )};`;
};

const isNoOp = ( declaration: string ) => {
	const property = propertyOf( declaration );
	const value = valueOf( declaration );
	if ( property === "background-position" ) return zeroPosition.test( value );
	if ( property === "background-blend-mode" ) {
		return listOf( value ).every( ( mode ) => mode === "normal" );
	}
	return false;
};

const sideValues = ( declarations: string[] ) => {
	const values = new Map<string, string>();
	const inset = declarations.find( ( declaration ) => propertyOf( declaration ) === "inset" );
	if ( inset ) {
		const [ top = "", right = top, bottom = top, left = right ] = splitAtTopLevel(
			valueOf( inset ),
			( character ) => character === " "
		)
			.parts
			.filter( Boolean );
		[ top, right, bottom, left ].forEach( ( value, index ) =>
			values.set( sides[index] ?? "", value )
		);
	}
	for ( const declaration of declarations ) {
		const property = propertyOf( declaration );
		if ( sides.some( ( side ) => side === property ) ) {
			values.set( property, valueOf( declaration ) );
		}
	}
	return values;
};

const isNonZero = ( values: Map<string, string>, side: string ) =>
	!zeroLength.test( values.get( side ) ?? "0" );

const authoredOffsetsThatApply = (
	values: Map<string, string>,
	position: string,
	authoredSides: ReadonlySet<string>
) => {
	const authored = sides.filter( ( side ) => authoredSides.has( side ) );
	if ( position !== "relative" ) return authored;
	return [ [ "top", "bottom" ], [ "left", "right" ] ].flatMap( ( [ start = "", end = "" ] ) => {
		const side = authoredSides.has( end ) && !authoredSides.has( start ) ? end : start;
		return isNonZero( values, side ) ? [ side ] : [];
	} );
};

const offsetsThatApply = (
	values: Map<string, string>,
	position: string,
	has: ( property: string ) => boolean,
	authoredSides?: ReadonlySet<string>
): string[] => {
	if ( position !== "relative" && position !== "absolute" && position !== "fixed" ) return [];
	if ( authoredSides ) return authoredOffsetsThatApply( values, position, authoredSides );
	if ( position === "relative" ) {
		return [ "top", "left" ].filter( ( side ) => isNonZero( values, side ) );
	}
	return [
		"top",
		"left",
		...( has( "height" ) ? [] : [ "bottom" ] ),
		...( has( "width" ) ? [] : [ "right" ] )
	];
};

export const shortestBox = ( [ top = "", right = "", bottom = "", left = "" ]: string[] ) => {
	if ( right !== left ) return `${top} ${right} ${bottom} ${left}`;
	if ( top !== bottom ) return `${top} ${right} ${bottom}`;
	return top === right ? top : `${top} ${right}`;
};

export const trimmedOffsets = (
	declarations: string[],
	position: string,
	authoredSides?: ReadonlySet<string>
) => {
	if ( position === "sticky" ) return declarations;
	const values = sideValues( declarations );
	if ( values.size === 0 ) return declarations;
	const has = ( property: string ) =>
		declarations.some( ( declaration ) => propertyOf( declaration ) === property );
	const kept = offsetsThatApply( values, position, has, authoredSides ).filter( ( side ) =>
		values.has( side )
	);
	const isOffset = ( declaration: string ) => {
		const property = propertyOf( declaration );
		return property === "inset" || sides.some( ( side ) => side === property );
	};
	const first = declarations.findIndex( isOffset );
	const replacement = kept.length === 4
		? [ `inset: ${shortestBox( sides.map( ( side ) => values.get( side ) ?? "" ) )};` ]
		: sides.filter( ( side ) => kept.includes( side ) ).map( ( side ) =>
			`${side}: ${values.get( side )};`
		);
	const rest = declarations.filter( ( declaration ) => !isOffset( declaration ) );
	rest.splice( first, 0, ...replacement );
	return rest;
};

const transparentColor = /rgba\(0, 0, 0, 0\)/g;
const zeroPixels = /(^|[\s(,])0px(?=[\s),;]|$)/g;

const opaqueRgb = /rgb\((\d+), (\d+), (\d+)\)/g;

const srgbColor =
	/color\(srgb (-?[\d.]+(?:e-?\d+)?) (-?[\d.]+(?:e-?\d+)?) (-?[\d.]+(?:e-?\d+)?)(?: \/ ([\d.]+))?\)/g;

const byteOf = ( channel: string ) => {
	const scaled = Number( channel ) * 255;
	const byte = Math.round( scaled );
	return Math.abs( scaled - byte ) < 0.01 && byte >= 0 && byte <= 255 ? byte : null;
};

const plainSrgb = ( match: string, ...channels: string[] ) => {
	const bytes = channels.slice( 0, 3 ).map( byteOf );
	if ( bytes.some( ( byte ) => byte === null ) ) return match;
	const alpha = channels[3];
	return alpha === undefined || Number( alpha ) === 1
		? `rgb(${bytes.join( ", " )})`
		: `rgba(${bytes.join( ", " )}, ${Number( alpha )})`;
};

const hexChannel = ( channel: string ) => Number( channel ).toString( 16 ).padStart( 2, "0" );
const doubledHex = /#([\da-f])\1([\da-f])\2([\da-f])\3(?:([\da-f])\4)?(?![\da-f])/gi;
const shadowProperties = [ "box-shadow", "text-shadow" ];
const lengthToken = /^-?[\d.]/;

const shorterHex = ( value: string ) =>
	value.replace(
		doubledHex,
		( _match, red: string, green: string, blue: string, alpha: string | undefined ) =>
			`#${red}${green}${blue}${alpha ?? ""}`
	);

const readableShadow = ( value: string ) =>
	listOf( value )
		.map( ( layer ) => {
			const tokens = splitAtTopLevel( layer, ( character ) => character === " " )
				.parts
				.filter(
					Boolean
				);
			const isInset = tokens.includes( "inset" );
			const lengths = tokens.filter( ( token ) => lengthToken.test( token ) );
			const colors = tokens.filter( ( token ) =>
				token !== "inset" && !lengthToken.test( token )
			);
			return [ ...( isInset ? [ "inset" ] : [] ), ...lengths, ...colors ].join( " " );
		} )
		.join( ", " );

const literal = /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|url\((?:[^)"']|"[^"]*"|'[^']*')*\))/;

const outsideLiterals = ( value: string, change: ( part: string ) => string ) =>
	value
		.split( literal )
		.map( ( part, index ) => index % 2 === 1 ? part : change( part ) )
		.join( "" );

const readablePart = ( part: string, hasCalc: boolean ) => {
	const colors = part
		.replace(
			srgbColor,
			( match, red: string, green: string, blue: string, alpha?: string ) =>
				plainSrgb( match, red, green, blue, ...alpha === undefined ? [] : [ alpha ] )
		)
		.replace( transparentColor, "transparent" )
		.replace(
			opaqueRgb,
			( _match, red: string, green: string, blue: string ) =>
				`#${hexChannel( red )}${hexChannel( green )}${hexChannel( blue )}`
		);
	return shorterHex( hasCalc ? colors : colors.replace( zeroPixels, "$10" ) );
};

export const readableValue = ( declaration: string ) => {
	const property = propertyOf( declaration );
	const raw = valueOf( declaration );
	const value = outsideLiterals( raw, ( part ) => readablePart( part, raw.includes( "calc(" ) ) );
	return `${property}: ${
		shadowProperties.includes( property ) ? readableShadow( value ) : value
	};`;
};

const borderParts = [ "border-width", "border-style", "border-color" ];

const noBorder = ( declarations: string[] ) => {
	const hasOtherBorder = declarations.some( ( declaration ) =>
		[ "border", "border-width", "border-color" ].includes( propertyOf( declaration ) )
	);
	return hasOtherBorder
		? declarations
		: declarations.map( ( declaration ) =>
			propertyOf( declaration ) === "border-style" && valueOf( declaration ) === "none"
				? "border: 0;"
				: declaration
		);
};

const combinedBorder = ( declarations: string[] ) => {
	const values = new Map(
		declarations
			.filter( ( declaration ) => borderParts.includes( propertyOf( declaration ) ) )
			.map( ( declaration ) => [ propertyOf( declaration ), valueOf( declaration ) ] )
	);
	const isSingle = ( value: string | undefined ) =>
		value !== undefined
		&& splitAtTopLevel( value, ( character ) => character === " " ).parts.length === 1;
	if ( !borderParts.every( ( part ) => isSingle( values.get( part ) ) ) ) return declarations;
	const first = declarations.findIndex( ( declaration ) =>
		borderParts.includes( propertyOf( declaration ) )
	);
	const rest = declarations.filter( ( declaration ) =>
		!borderParts.includes( propertyOf( declaration ) )
	);
	rest.splice(
		first,
		0,
		`border: ${values.get( "border-width" )} ${values.get( "border-style" )} ${
			values.get( "border-color" )
		};`
	);
	return rest;
};

export const positionIn = ( declarations: string[] ) =>
	valueOf(
		declarations.find( ( declaration ) => propertyOf( declaration ) === "position" )
			?? "position: static;"
	);

export const tidyDeclarations = (
	declarations: string[],
	authoredSides?: ReadonlySet<string>
) => noBorder( combinedBorder( combinedTransitions(
	trimmedOffsets(
		declarations.filter( ( declaration ) => !isNoOp( declaration ) ).map(
			simplified
		),
		positionIn( declarations ),
		authoredSides
	)
) ) )
	.map( readableValue );

const borderBoxDeclaration = /^box-sizing:\s*border-box;?$/;

export const withoutBorderBox = ( declarations: string[] ) =>
	declarations.filter( ( declaration ) => !borderBoxDeclaration.test( declaration.trim() ) );

export const borderBoxScopedCss =
	"&,\n&::before,\n&::after,\n*,\n*::before,\n*::after {\n\tbox-sizing: border-box;\n}";
