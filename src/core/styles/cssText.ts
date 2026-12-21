import { indent } from "./styleSheets";

type TopLevelSplit = { parts: string[]; separators: string[] };

const openers = "([";
const closers = ")]";
const quotes = "\"'";
const cssUrl = /url\(\s*(["']?)(.*?)\1\s*\)/g;
const nonRelativeUrl = /^(data:|blob:|#|about:)/;

export const splitAtTopLevel = (
	text: string,
	isSeparator: ( character: string ) => boolean
): TopLevelSplit => {
	const parts = [ "" ];
	const separators: string[] = [];
	let depth = 0;
	let openQuote: string | null = null;
	const append = ( characters: string ) => parts[parts.length - 1] += characters;

	for ( let index = 0; index < text.length; index++ ) {
		const character = text.charAt( index );
		if ( character === "\\" ) {
			append( character + text.charAt( ++index ) );
		} else if ( openQuote ) {
			if ( character === openQuote ) openQuote = null;
			append( character );
		} else if ( quotes.includes( character ) ) {
			openQuote = character;
			append( character );
		} else if ( depth === 0 && isSeparator( character ) ) {
			separators.push( character );
			parts.push( "" );
		} else {
			if ( openers.includes( character ) ) depth++;
			if ( closers.includes( character ) ) depth--;
			append( character );
		}
	}
	return { parts, separators };
};

export const absolutizeCssUrls = ( css: string, baseUrl: string ) =>
	css.replace( cssUrl, ( original, _quote: string, url: string ) => {
		if ( nonRelativeUrl.test( url ) || !URL.canParse( url, baseUrl ) ) return original;
		return `url("${new URL( url, baseUrl ).href}")`;
	} );

export const declarationsOf = ( style: CSSStyleDeclaration, baseUrl: string ) =>
	splitAtTopLevel(
		absolutizeCssUrls( style.cssText, baseUrl ),
		( character ) => character === ";"
	)
		.parts
		.map( ( declaration ) => declaration.trim() )
		.filter( Boolean )
		.map( ( declaration ) => `${declaration};` );

export const blockCss = ( prelude: string, lines: string[] ) =>
	`${prelude} {\n${indent( lines.join( "\n" ) )}\n}`;
