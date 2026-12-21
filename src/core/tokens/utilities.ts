import type { TokenProperty } from "../../shared/properties";
import { parseCssColor } from "../color/cssColor";
import { splitAtTopLevel } from "../styles/cssText";

export type UtilityToken = { name: string; path: string[]; value: string; isNegative: boolean };

export type UtilityClass = { utility: string; isNegative: boolean; arbitrary: string | null };

type Family = {
	prefixes: string[];
	path: string;
	themeNames: ( key: string ) => string[];
	read: ( style: CSSStyleDeclaration ) => string;
};

const colorProperties = [
	"background-color",
	"color",
	"border-color",
	"border-top-color",
	"border-right-color",
	"border-bottom-color",
	"border-left-color",
	"outline-color",
	"fill",
	"stroke",
	"text-decoration-color",
	"caret-color",
	"accent-color",
	"--tw-ring-color",
	"--tw-ring-offset-color",
	"--tw-shadow-color"
];

const colorPrefixes = [
	"bg",
	"text",
	"border",
	"border-x",
	"border-y",
	"border-t",
	"border-r",
	"border-b",
	"border-l",
	"ring",
	"ring-offset",
	"outline",
	"fill",
	"stroke",
	"accent",
	"caret",
	"decoration",
	"divide",
	"placeholder",
	"shadow"
];

const radiusPrefixes = [
	"rounded",
	"rounded-t",
	"rounded-r",
	"rounded-b",
	"rounded-l",
	"rounded-tl",
	"rounded-tr",
	"rounded-br",
	"rounded-bl",
	"rounded-s",
	"rounded-e"
];

const spacingPrefixes = [
	"p",
	"px",
	"py",
	"pt",
	"pr",
	"pb",
	"pl",
	"m",
	"mx",
	"my",
	"mt",
	"mr",
	"mb",
	"ml",
	"gap",
	"gap-x",
	"gap-y"
];

const internalOpacity = /var\(--tw-[\w-]+\)/g;

const firstValue = ( style: CSSStyleDeclaration, properties: string[] ) => {
	for ( const property of properties ) {
		const value = style.getPropertyValue( property ).trim();
		if ( value ) return value;
	}
	return "";
};

const readColor = ( style: CSSStyleDeclaration ) => {
	const value = firstValue( style, colorProperties ).replace( internalOpacity, "1" );
	return value && parseCssColor( value ) ? value : "";
};

const families: Family[] = [
	{
		prefixes: colorPrefixes,
		path: "color",
		themeNames: ( key ) => [ `--color-${key}` ],
		read: readColor
	},
	{
		prefixes: [ "text" ],
		path: "text",
		themeNames: ( key ) => [ `--text-${key}` ],
		read: ( style ) => firstValue( style, [ "font-size" ] )
	},
	{
		prefixes: [ "font" ],
		path: "font-weight",
		themeNames: ( key ) => [ `--font-weight-${key}` ],
		read: ( style ) => firstValue( style, [ "font-weight" ] )
	},
	{
		prefixes: [ "font" ],
		path: "font",
		themeNames: ( key ) => [ `--font-${key}` ],
		read: ( style ) => firstValue( style, [ "font-family" ] )
	},
	{
		prefixes: radiusPrefixes,
		path: "radius",
		themeNames: ( key ) => [ `--radius-${key}` ],
		read: ( style ) =>
			firstValue( style, [
				"border-radius",
				"border-top-left-radius",
				"border-top-right-radius",
				"border-bottom-right-radius",
				"border-bottom-left-radius",
				"border-start-start-radius",
				"border-start-end-radius"
			] )
	},
	{
		prefixes: [ "shadow", "inset-shadow", "drop-shadow" ],
		path: "shadow",
		themeNames: (
			key
		) => [ `--shadow-${key}`, `--inset-shadow-${key}`, `--drop-shadow-${key}` ],
		read: ( style ) => firstValue( style, [ "--tw-shadow" ] )
	},
	{
		prefixes: spacingPrefixes,
		path: "spacing",
		themeNames: () => [],
		read: ( style ) =>
			firstValue( style, [
				"padding",
				"padding-top",
				"padding-right",
				"padding-left",
				"padding-inline",
				"padding-block",
				"margin",
				"margin-top",
				"margin-right",
				"margin-left",
				"margin-inline",
				"margin-block",
				"gap",
				"column-gap",
				"row-gap"
			] )
	},
	{
		prefixes: [ "leading" ],
		path: "leading",
		themeNames: ( key ) => [ `--leading-${key}` ],
		read: ( style ) => firstValue( style, [ "line-height" ] )
	},
	{
		prefixes: [ "tracking" ],
		path: "tracking",
		themeNames: ( key ) => [ `--tracking-${key}` ],
		read: ( style ) => firstValue( style, [ "letter-spacing" ] )
	},
	{
		prefixes: [ "duration" ],
		path: "duration",
		themeNames: () => [],
		read: ( style ) => firstValue( style, [ "transition-duration" ] )
	},
	{
		prefixes: [ "ease" ],
		path: "ease",
		themeNames: ( key ) => [ `--ease-${key}` ],
		read: ( style ) => firstValue( style, [ "transition-timing-function" ] )
	},
	{
		prefixes: [ "blur" ],
		path: "blur",
		themeNames: ( key ) => [ `--blur-${key}` ],
		read: () => ""
	},
	{
		prefixes: [ "animate" ],
		path: "animate",
		themeNames: ( key ) => [ `--animate-${key}` ],
		read: () => ""
	}
];

const classInSelector = /\.((?:\\[\da-f]{1,6}\s?|\\.|[\w-]|[^\x00-\x7f])+)/gi;
const cssEscape = /\\([\da-f]{1,6}\s?|.)/gi;
const typeHint = /^[a-z-]+:/;
const negativeCalc = /^calc\((.+?)\s*\*\s*-((?:\d*\.)?\d+)\s*\)$/;

const topLevelParts = ( text: string, separator: string ) =>
	splitAtTopLevel( text, ( character ) => character === separator ).parts;

const arbitraryOf = ( utility: string ) => {
	if ( !utility.endsWith( "]" ) ) return null;
	const open = utility.indexOf( "[" );
	return open === -1 ? null : utility.slice( open + 1, -1 );
};

export const utilityOf = ( className: string ): UtilityClass | null => {
	const last = topLevelParts( className, ":" ).at( -1 ) ?? "";
	const unflagged = last.replace( /^!/, "" ).replace( /!$/, "" );
	if ( !unflagged || unflagged.startsWith( "[" ) ) return null;
	const isNegative = unflagged.startsWith( "-" );
	const utility = topLevelParts( isNegative ? unflagged.slice( 1 ) : unflagged, "/" )[0] ?? "";
	return utility ? { utility, isNegative, arbitrary: arbitraryOf( utility ) } : null;
};

const arbitraryKeyOf = ( arbitrary: string ) =>
	arbitrary.replace( typeHint, "" ).replaceAll( "_", " " ).trim();

const splitsOf = ( { utility, arbitrary }: UtilityClass ) => {
	if ( arbitrary !== null ) {
		const prefix = utility.slice( 0, utility.indexOf( "-[" ) );
		const key = arbitraryKeyOf( arbitrary );
		return families.flatMap( ( family ) =>
			family.prefixes.includes( prefix ) && key ? [ { family, prefix, key } ] : []
		);
	}
	return families.flatMap( ( family ) =>
		family.prefixes.flatMap( ( prefix ) => {
			if ( utility === prefix ) return [ { family, prefix, key: "DEFAULT" } ];
			return utility.startsWith( `${prefix}-` )
				? [ { family, prefix, key: utility.slice( prefix.length + 1 ) } ]
				: [];
		} )
	);
};

export const themeNamesForClass = ( className: string ) => {
	const parsed = utilityOf( className );
	return parsed && parsed.arbitrary === null
		? splitsOf( parsed ).flatMap( ( { family, key } ) => family.themeNames( key ) )
		: [];
};

const unescapeCss = ( escaped: string ) =>
	escaped.replace( cssEscape, ( _match, sequence: string ) => {
		const hex = /^[\da-f]+/i.exec( sequence )?.[0];
		return hex ? String.fromCodePoint( parseInt( hex, 16 ) ) : sequence;
	} );

export const lastClassOf = ( selector: string ) => {
	const classes = [ ...selector.matchAll( classInSelector ) ];
	const escaped = classes.at( -1 )?.[1];
	return escaped ? unescapeCss( escaped ) : null;
};

export const positiveValueOf = ( value: string ) => {
	const trimmed = value.trim();
	const calc = negativeCalc.exec( trimmed );
	if ( calc ) {
		const [ , amount = "", factor = "" ] = calc;
		return Number( factor ) === 1 ? amount.trim() : `calc(${amount.trim()} * ${factor})`;
	}
	return trimmed.startsWith( "-" ) && !trimmed.startsWith( "--" ) ? trimmed.slice( 1 ) : trimmed;
};

const identityOf = ( family: Family, key: string, arbitrary: string | null ) =>
	arbitrary === null
		? {
			name: [ family.path, ...key.split( "-" ) ].join( "-" ),
			path: [ family.path, ...key.split( "-" ) ]
		}
		: { name: `${family.path}-[${key}]`, path: [ family.path, "arbitrary", key ] };

export const utilityTokenOf = (
	className: string,
	style: CSSStyleDeclaration
): UtilityToken | null => {
	const parsed = utilityOf( className );
	if ( !parsed ) return null;
	for ( const { family, key } of splitsOf( parsed ) ) {
		const read = family.read( style );
		if ( !read ) continue;
		return {
			...identityOf( family, key, parsed.arbitrary ),
			value: parsed.isNegative ? positiveValueOf( read ) : read,
			isNegative: parsed.isNegative
		};
	}
	return null;
};

const propertyOfSplit = ( family: Family, prefix: string ): TokenProperty | null => {
	if ( family.path === "text" ) return "font-size";
	if ( family.path === "radius" ) return "border-radius";
	if ( family.path !== "color" ) return null;
	if ( prefix === "bg" ) return "background-color";
	if ( prefix === "text" ) return "color";
	return prefix.startsWith( "border" ) ? "border-color" : null;
};

export const utilityNamesOfClass = ( className: string ) => {
	const parsed = utilityOf( className );
	if ( !parsed ) return [];
	return splitsOf( parsed ).flatMap( ( { family, prefix, key } ) => {
		const property = propertyOfSplit( family, prefix );
		return property
			? [ { property, name: identityOf( family, key, parsed.arbitrary ).name } ]
			: [];
	} );
};
