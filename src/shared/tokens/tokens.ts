export const tokenTypes = [
	"color",
	"dimension",
	"fontFamily",
	"fontWeight",
	"number",
	"shadow",
	"duration",
	"cubicBezier",
	"other"
] as const;

export type TokenType = typeof tokenTypes[number];

export const frameworks = [
	"Tailwind v3",
	"Tailwind v4",
	"Bootstrap",
	"shadcn",
	"MUI",
	"Open Props",
	"Radix Colors"
] as const;

export type Framework = typeof frameworks[number];

export type TokenMode = { selector: string; conditions: string[]; value: string };

export const modeLabelOf = ( { selector, conditions }: TokenMode ) =>
	[ ...conditions, selector ].join( " " );

export type Token = {
	name: string;
	path: string[];
	type: TokenType;
	value: string;
	resolved: string;
	hex: string | null;
	pixels: number | null;
	modes: TokenMode[];
	usage: number;
	source: "variable" | "utility";
	hiddenBy: string | null;
};

export type TokenSuggestion = {
	value: string;
	type: "color" | "dimension";
	hex: string | null;
	pixels: number | null;
	names: string[];
	usage: number;
};

export type TokenScan = {
	url: string;
	frameworks: Framework[];
	tokens: Token[];
	usesByName: Record<string, number>;
	suggestions: TokenSuggestion[];
	unreadableSheets: number;
	capped: boolean;
};

export type DocumentTokens = { frame: string | null; label: string; scan: TokenScan };

export type PageTokens = { url: string; documents: DocumentTokens[]; skippedFrames: number };

export const maxScannedFrames = 30;

const frameworkPrefixes = [ "tw-", "bs-", "mui-" ];

const categoryWords = [
	"color",
	"colors",
	"text",
	"font",
	"radius",
	"rounded",
	"shadow",
	"inset-shadow",
	"drop-shadow",
	"spacing",
	"space",
	"size",
	"breakpoint",
	"container",
	"leading",
	"tracking",
	"ease",
	"animate",
	"blur",
	"perspective",
	"aspect",
	"duration",
	"z",
	"opacity",
	"border",
	"font-weight"
];

const groupOfType: Record<TokenType, string> = {
	color: "color",
	dimension: "size",
	fontFamily: "font",
	fontWeight: "font-weight",
	number: "number",
	shadow: "shadow",
	duration: "duration",
	cubicBezier: "easing",
	other: "other"
};

const typeOfCategory: Record<string, TokenType> = {
	color: "color",
	colors: "color",
	radius: "dimension",
	rounded: "dimension",
	spacing: "dimension",
	space: "dimension",
	size: "dimension",
	breakpoint: "dimension",
	container: "dimension",
	blur: "dimension",
	tracking: "dimension",
	perspective: "dimension",
	shadow: "shadow",
	"inset-shadow": "shadow",
	"drop-shadow": "shadow",
	"font-weight": "fontWeight",
	ease: "cubicBezier",
	duration: "duration",
	leading: "number",
	z: "number",
	opacity: "number"
};

const twoWordCategories = [ "font-weight", "inset-shadow", "drop-shadow" ];
const lengthValue = /^-?(\d*\.)?\d+(px|rem|em|vh|vw|ch|ex|%)$/;
const durationValue = /^(\d*\.)?\d+m?s$/;
const numberValue = /^-?(\d*\.)?\d+$/;
const easingValue = /^(cubic-bezier\(|steps\(|linear\(|ease(-in|-out|-in-out)?$|linear$)/;
const hslTriplet = /^-?(\d*\.)?\d+(deg)?\s+(\d*\.)?\d+%\s+(\d*\.)?\d+%$/;
const genericFamilies =
	/\b(sans-serif|serif|monospace|system-ui|ui-sans-serif|ui-serif|ui-monospace|cursive)\b/;
const shadowValue =
	/(-?(\d*\.)?\d+(px|rem)?\s+){2,}.*(rgb|hsl|oklch|#|color|black|white|transparent|currentcolor)/i;

export const isHslTriplet = ( value: string ) => hslTriplet.test( value.trim() );

const typeFromValue = ( value: string, isColor: boolean ): TokenType | null => {
	const trimmed = value.trim();
	if ( isColor ) return "color";
	if ( lengthValue.test( trimmed ) || trimmed.startsWith( "calc(" ) ) return "dimension";
	if ( durationValue.test( trimmed ) ) return "duration";
	if ( easingValue.test( trimmed ) ) return "cubicBezier";
	if ( numberValue.test( trimmed ) ) return "number";
	if ( genericFamilies.test( trimmed ) || /^["'][^"']+["']/.test( trimmed ) ) return "fontFamily";
	if ( shadowValue.test( trimmed ) ) return "shadow";
	return null;
};

const typeFromPath = ( path: string[] ): TokenType | null => {
	const [ category = "", key = "" ] = path;
	if ( category === "font" ) return /^\d+$/.test( key ) ? "fontWeight" : "fontFamily";
	if ( category === "text" ) return path.at( -1 ) === "line-height" ? "number" : "dimension";
	return typeOfCategory[category] ?? null;
};

export const inferTokenType = ( path: string[], value: string, isColor: boolean ): TokenType => {
	const fromPath = typeFromPath( path );
	const fromValue = typeFromValue( value, isColor );
	if ( fromValue === "color" ) return "color";
	if ( fromPath === "fontFamily" && fromValue !== "fontFamily" && fromValue !== null ) {
		return fromValue === "number" ? "fontWeight" : fromValue;
	}
	return fromPath ?? fromValue ?? "other";
};

const splitWords = ( name: string ) => {
	const words = name.split( "-" ).filter( Boolean );
	const [ first = "", second = "" ] = words;
	const twoWords = `${first}-${second}`;
	return twoWordCategories.includes( twoWords ) ? [ twoWords, ...words.slice( 2 ) ] : words;
};

export const stripFrameworkPrefix = ( name: string ) => {
	const bare = name.replace( /^--/, "" );
	const prefix = frameworkPrefixes.find( ( candidate ) => bare.startsWith( candidate ) );
	return prefix ? bare.slice( prefix.length ) : bare;
};

const letterWord = /^[a-z]{3,}$/i;

export const isUnclearName = ( name: string ) =>
	!stripFrameworkPrefix( name ).split( /[-_]+/ ).some( ( word ) =>
		categoryWords.includes( word.toLowerCase() ) || letterWord.test( word )
	);

export const pathOfName = ( name: string ) => {
	const [ main = "", ...parts ] = stripFrameworkPrefix( name ).split( "--" );
	const words = splitWords( main );
	return [ ...words, ...parts ].map( ( word ) => ( word === "colors" ? "color" : word ) );
};

export const groupedPath = ( path: string[], type: TokenType ) => {
	const [ category = "" ] = path;
	return categoryWords.includes( category ) ? path : [ groupOfType[type], path.join( "-" ) ];
};

export const pathText = ( path: string[] ) => path.join( " / " );

export const tokenGroupTitles = [
	"Colors",
	"Typography",
	"Spacing",
	"Radius",
	"Shadows",
	"Sizes",
	"Motion",
	"Other"
] as const;

export type TokenGroupTitle = typeof tokenGroupTitles[number];

const typographyWords = [ "text", "font", "font-weight", "leading", "tracking" ];

export const groupOfToken = ( { type, path }: Token ): TokenGroupTitle => {
	const [ category = "" ] = path;
	if ( type === "color" ) return "Colors";
	if ( type === "shadow" ) return "Shadows";
	if ( typographyWords.includes( category ) || type === "fontFamily" || type === "fontWeight" ) {
		return "Typography";
	}
	if ( category === "spacing" || category === "space" ) return "Spacing";
	if ( category === "rounded" || path.includes( "radius" ) ) return "Radius";
	if ( type === "duration" || type === "cubicBezier" || category === "animate" ) return "Motion";
	return type === "dimension" ? "Sizes" : "Other";
};
