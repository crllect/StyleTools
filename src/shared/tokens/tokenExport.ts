import type { Token, TokenMode } from "./tokens";
import { isHslTriplet, modeLabelOf } from "./tokens";

export const exportFormats = [
	{ id: "w3c", label: "Design tokens JSON", fileName: "tokens.json" },
	{ id: "css", label: "CSS variables", fileName: "tokens.css" },
	{ id: "tailwind", label: "Tailwind v4 @theme", fileName: "theme.css" },
	{ id: "scss", label: "SCSS variables", fileName: "_tokens.scss" }
] as const;

export type ExportFormat = typeof exportFormats[number]["id"];

type TokenEntry = { $type: string; $value: unknown; $extensions?: Record<string, unknown> };

type TokenTree = { [key: string]: TokenTree | TokenEntry };

const tailwindNamespaces: Record<string, string> = {
	color: "color",
	text: "text",
	font: "font",
	"font-weight": "font-weight",
	radius: "radius",
	rounded: "radius",
	shadow: "shadow",
	spacing: "spacing",
	space: "spacing",
	leading: "leading",
	tracking: "tracking",
	ease: "ease",
	breakpoint: "breakpoint",
	container: "container",
	blur: "blur"
};

const cubicBezier = /^cubic-bezier\(([^)]+)\)$/;
const scssSigil = "$";

const safeSegment = ( segment: string ) => segment.replace( /[^\w-]/g, "_" );

export const exportValueOf = ( { type, resolved, hex }: Token ) => {
	if ( type === "color" && isHslTriplet( resolved ) ) return `hsl(${resolved})`;
	if ( type === "color" && resolved.includes( "var(" ) && hex ) return hex;
	return resolved;
};

const w3cValueOf = ( token: Token ): unknown => {
	const value = exportValueOf( token );
	if ( token.type === "color" ) return token.hex ?? value;
	if ( token.type === "number" || token.type === "fontWeight" ) {
		return Number.isNaN( Number( value ) ) ? value : Number( value );
	}
	const bezier = cubicBezier.exec( value );
	if ( token.type === "cubicBezier" && bezier?.[1] ) return bezier[1].split( "," ).map( Number );
	return value;
};

const isEntry = ( node: TokenTree | TokenEntry | undefined ): node is TokenEntry =>
	node !== undefined && "$value" in node;

const insert = ( tree: TokenTree, path: string[], entry: TokenEntry ) => {
	const [ head = "token", ...rest ] = path;
	const existing = tree[head];
	if ( rest.length === 0 ) {
		if ( existing && !isEntry( existing ) ) existing.DEFAULT = entry;
		else tree[head] = entry;
		return;
	}
	const branch: TokenTree = existing === undefined
		? {}
		: isEntry( existing )
		? { DEFAULT: existing }
		: existing;
	tree[head] = branch;
	insert( branch, rest, entry );
};

const modesExtension = ( modes: TokenMode[] ) =>
	modes.length === 0 ? {} : {
		$extensions: {
			"com.styletools.modes": Object.fromEntries(
				modes.map( ( mode ) => [ modeLabelOf( mode ), mode.value ] )
			)
		}
	};

const toW3c = ( tokens: Token[] ) => {
	const tree: TokenTree = {};
	for ( const token of tokens ) {
		insert( tree, token.path, {
			$type: token.type,
			$value: w3cValueOf( token ),
			...modesExtension( token.modes )
		} );
	}
	return `${JSON.stringify( tree, null, "\t" )}\n`;
};

export const cssNameOf = ( token: Token ) =>
	token.source === "variable" ? token.name : `--${token.path.map( safeSegment ).join( "-" )}`;

const tailwindNameOf = ( { name, source, path: [ category = "", ...rest ] }: Token ) => {
	const namespace = tailwindNamespaces[category] ?? category;
	const isThemeName = source === "variable"
		&& ( name === `--${namespace}` || name.startsWith( `--${namespace}-` ) );
	return isThemeName ? name : `--${[ namespace, ...rest ].map( safeSegment ).join( "-" )}`;
};

const block = ( prelude: string, lines: string[] ) => `${prelude} {\n${lines.join( "\n" )}\n}`;

const wrapInConditions = ( conditions: string[], css: string ) =>
	conditions.reduceRight(
		( inner, condition ) =>
			block( condition, inner.split( "\n" ).map( ( line ) => `\t${line}` ) ),
		css
	);

const declaration = ( name: string, value: string ) => `\t${name}: ${value};`;

const modeBlocksOf = ( tokens: Token[] ) => {
	const blocks = new Map<string, { mode: TokenMode; lines: string[] }>();
	for ( const token of tokens ) {
		for ( const mode of token.modes ) {
			const key = modeLabelOf( mode );
			const entry = blocks.get( key ) ?? { mode, lines: [] };
			entry.lines.push( declaration( cssNameOf( token ), mode.value ) );
			blocks.set( key, entry );
		}
	}
	return [ ...blocks.values() ].map( ( { mode, lines } ) =>
		wrapInConditions( mode.conditions, block( mode.selector, lines ) )
	);
};

const toCss = ( tokens: Token[] ) => {
	const base = block(
		":root",
		tokens.map( ( token ) => declaration( cssNameOf( token ), exportValueOf( token ) ) )
	);
	return `${[ base, ...modeBlocksOf( tokens ) ].join( "\n\n" )}\n`;
};

const toTailwind = ( tokens: Token[] ) =>
	`${
		block(
			"@theme",
			tokens.map( ( token ) =>
				declaration( tailwindNameOf( token ), exportValueOf( token ) )
			)
		)
	}\n`;

const scssLineOf = ( token: Token ) =>
	`${scssSigil}${token.path.map( safeSegment ).join( "-" )}: ${exportValueOf( token )};`;

const toScss = ( tokens: Token[] ) => `${tokens.map( scssLineOf ).join( "\n" )}\n`;

const exporters: Record<ExportFormat, ( tokens: Token[] ) => string> = {
	w3c: toW3c,
	css: toCss,
	tailwind: toTailwind,
	scss: toScss
};

export const exportTokens = ( tokens: Token[], format: ExportFormat ) =>
	exporters[format]( tokens.filter( ( token ) => token.hiddenBy === null ) );
