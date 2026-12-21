import { sendRequest } from "../../shared/protocol";
import { allShadowRoots } from "../frames/shadowRoots";
import { absolutizeCssUrls } from "./cssText";
import { isOwnSheet } from "./ownSheets";

export type WalkedRule = {
	rule: CSSRule;
	root: Document | ShadowRoot;
	selector: string | null;
	context: string[];
	baseUrl: string;
};

export type RefetchedCopy = { copy: CSSStyleSheet; isComplete: boolean };

export type SheetPlace = { kind: "link"; link: HTMLLinkElement } | {
	kind: "import";
	rule: CSSImportRule;
	owner: Element;
	context: string[];
};

export type RefetchedSheet = RefetchedCopy & {
	sheet: CSSStyleSheet;
	place: SheetPlace | null;
};

export type StyleSheetWalk = {
	rules: WalkedRule[];
	unreadableSheets: string[];
	refetchedSheets: RefetchedSheet[];
};

type WalkState = {
	context: string[];
	parentSelector: string | null;
	baseUrl: string;
	root: Document | ShadowRoot;
};

type ImportStatement = { start: number; end: number; text: string };

type ParsedImport = { url: string; context: string[] };

export type InlinedSheets = { text: string; isComplete: boolean };

const readableRulesOf = ( sheet: CSSStyleSheet ) => {
	try {
		return sheet.cssRules;
	} catch {
		return null;
	}
};

const refetchTimeoutMs = 4000;
const maxImportDepth = 8;
const refetchedByHref = new Map<string, Promise<RefetchedCopy | null>>();
const sheetTextByHref = new Map<string, Promise<string | null>>();

const fetchOwnText = async ( href: string ) => {
	try {
		const response = await fetch( href, { signal: AbortSignal.timeout( refetchTimeoutMs ) } );
		return response.ok ? await response.text() : null;
	} catch {
		return null;
	}
};

const nullAfter = ( milliseconds: number ) =>
	new Promise<null>( ( resolve ) => setTimeout( () => resolve( null ), milliseconds ) );

const fetchSheetText = async ( href: string ) => {
	const startedAt = performance.now();
	const own = await fetchOwnText( href );
	const remainingMs = refetchTimeoutMs - ( performance.now() - startedAt );
	if ( own !== null || remainingMs <= 0 ) return own;
	return Promise.race( [
		sendRequest( { type: "fetchSource", url: href } ),
		nullAfter( remainingMs )
	] );
};

const sheetTextOf = ( href: string ) => {
	const known = sheetTextByHref.get( href );
	if ( known ) return known;
	const text = fetchSheetText( href ).then( ( result ) => {
		if ( result === null ) sheetTextByHref.delete( href );
		return result;
	} );
	sheetTextByHref.set( href, text );
	return text;
};

const closingQuoteIndex = ( text: string, start: number ) => {
	const quote = text.charAt( start );
	for ( let index = start + 1; index < text.length; index++ ) {
		const character = text.charAt( index );
		if ( character === "\\" ) index++;
		else if ( character === quote ) return index;
	}
	return -1;
};

const closingParenIndex = ( text: string, start: number ) => {
	let quote: string | null = null;
	for ( let index = start + 1; index < text.length; index++ ) {
		const character = text.charAt( index );
		if ( character === "\\" ) {
			index++;
			continue;
		}
		if ( quote ) {
			if ( character === quote ) quote = null;
			continue;
		}
		if ( character === "\"" || character === "'" ) {
			quote = character;
			continue;
		}
		if ( character === ")" ) return index;
	}
	return -1;
};

const unescaped = ( text: string ) => text.replace( /\\(.)/g, "$1" );

const unquoted = ( text: string ) => {
	const trimmed = text.trim();
	const quote = trimmed.charAt( 0 );
	return ( quote === "\"" || quote === "'" ) && trimmed.charAt( trimmed.length - 1 ) === quote
		? unescaped( trimmed.slice( 1, -1 ) )
		: trimmed;
};

const importKeyword = /^@import(?![\w-])/i;

const parseImportStatement = ( statement: string ): ParsedImport | null => {
	const text = statement.trim().replace( /;$/, "" ).trim();
	if ( !importKeyword.test( text ) ) return null;
	let rest = text.replace( importKeyword, "" ).trimStart();
	let url: string | null = null;
	if ( /^url\(/i.test( rest ) ) {
		const open = rest.indexOf( "(" );
		const close = closingParenIndex( rest, open );
		if ( close === -1 ) return null;
		url = unquoted( rest.slice( open + 1, close ) );
		rest = rest.slice( close + 1 ).trimStart();
	} else if ( rest.startsWith( "\"" ) || rest.startsWith( "'" ) ) {
		const close = closingQuoteIndex( rest, 0 );
		if ( close === -1 ) return null;
		url = unescaped( rest.slice( 1, close ) );
		rest = rest.slice( close + 1 ).trimStart();
	}
	if ( !url ) return null;
	const context: string[] = [];
	const layer = /^layer(?![\w-])/i.exec( rest );
	if ( layer ) {
		const after = rest.slice( layer[0].length );
		if ( after.startsWith( "(" ) ) {
			const close = closingParenIndex( after, 0 );
			if ( close === -1 ) return null;
			const name = after.slice( 1, close ).trim();
			context.push( name ? `@layer ${name}` : "@layer" );
			rest = after.slice( close + 1 ).trimStart();
		} else {
			context.push( "@layer" );
			rest = after.trimStart();
		}
	}
	if ( /^supports\(/i.test( rest ) ) {
		const open = rest.indexOf( "(" );
		const close = closingParenIndex( rest, open );
		if ( close === -1 ) return null;
		const condition = rest.slice( open + 1, close ).trim();
		if ( condition ) context.push( `@supports (${condition})` );
		rest = rest.slice( close + 1 ).trimStart();
	}
	if ( rest ) context.push( `@media ${rest}` );
	return { url, context };
};

const importStatementsOf = ( css: string ) => {
	const statements: ImportStatement[] = [];
	let index = 0;
	let depth = 0;
	while ( index < css.length ) {
		const character = css.charAt( index );
		if ( character === "/" && css.charAt( index + 1 ) === "*" ) {
			const close = css.indexOf( "*/", index + 2 );
			index = close === -1 ? css.length : close + 2;
			continue;
		}
		if ( character === "\"" || character === "'" ) {
			const close = closingQuoteIndex( css, index );
			index = close === -1 ? css.length : close + 1;
			continue;
		}
		if ( character === "{" ) {
			depth++;
			index++;
			continue;
		}
		if ( character === "}" ) {
			if ( depth > 0 ) depth--;
			index++;
			continue;
		}
		if ( depth === 0 && css.slice( index, index + 7 ).toLowerCase() === "@import" ) {
			if ( /[\w-]/.test( css.charAt( index + 7 ) ) ) {
				index += 7;
				continue;
			}
			let end = index + 7;
			let quote: string | null = null;
			let parens = 0;
			while ( end < css.length ) {
				const inner = css.charAt( end );
				if ( inner === "/" && css.charAt( end + 1 ) === "*" ) {
					const close = css.indexOf( "*/", end + 2 );
					end = close === -1 ? css.length : close + 2;
					continue;
				}
				if ( inner === "\\" ) {
					end += 2;
					continue;
				}
				if ( quote ) {
					if ( inner === quote ) quote = null;
					end++;
					continue;
				}
				if ( inner === "\"" || inner === "'" ) {
					quote = inner;
					end++;
					continue;
				}
				if ( inner === "(" ) parens++;
				else if ( inner === ")" && parens > 0 ) parens--;
				else if ( inner === ";" && parens === 0 ) {
					end++;
					break;
				}
				end++;
			}
			statements.push( { start: index, end, text: css.slice( index, end ) } );
			index = end;
			continue;
		}
		index++;
	}
	return statements;
};

export const inlineImportedSheets = async (
	css: string,
	baseUrl: string,
	readText: ( url: string ) => Promise<string | null>,
	alreadyImported: ReadonlySet<string> = new Set(),
	depth = 0
): Promise<InlinedSheets> => {
	const statements = importStatementsOf( css );
	if ( statements.length === 0 ) {
		return { text: absolutizeCssUrls( css, baseUrl ), isComplete: true };
	}
	let cursor = 0;
	let output = "";
	let isComplete = true;
	for ( const statement of statements ) {
		output += absolutizeCssUrls( css.slice( cursor, statement.start ), baseUrl );
		cursor = statement.end;
		const parsed = parseImportStatement( statement.text );
		if ( !parsed || !URL.canParse( parsed.url, baseUrl ) ) {
			isComplete = false;
			continue;
		}
		const url = new URL( parsed.url, baseUrl ).href;
		if ( alreadyImported.has( url ) ) continue;
		if ( depth >= maxImportDepth ) {
			isComplete = false;
			continue;
		}
		const imported = await readText( url );
		if ( imported === null ) {
			isComplete = false;
			continue;
		}
		const inlined = await inlineImportedSheets(
			imported,
			url,
			readText,
			new Set( [ ...alreadyImported, url ] ),
			depth + 1
		);
		if ( !inlined.isComplete ) isComplete = false;
		output += `${wrapInContext( parsed.context, inlined.text )}\n`;
	}
	output += absolutizeCssUrls( css.slice( cursor ), baseUrl );
	return { text: output, isComplete };
};

const refetch = async ( href: string ): Promise<RefetchedCopy | null> => {
	const raw = await sheetTextOf( href );
	if ( raw === null ) return null;
	const { text, isComplete } = await inlineImportedSheets(
		raw,
		href,
		sheetTextOf,
		new Set( [ href ] )
	);
	try {
		const copy = new CSSStyleSheet( { baseURL: href } );
		copy.replaceSync( text );
		return { copy, isComplete };
	} catch {
		return null;
	}
};

const refetchedCopyOf = ( href: string ) => {
	const known = refetchedByHref.get( href );
	if ( known ) return known;
	const rules = refetch( href ).then( ( result ) => {
		if ( result === null ) refetchedByHref.delete( href );
		return result;
	} );
	refetchedByHref.set( href, rules );
	return rules;
};

export const rulesOf = async ( sheet: CSSStyleSheet ) =>
	readableRulesOf( sheet )
		?? ( sheet.href ? ( await refetchedCopyOf( sheet.href ) )?.copy.cssRules ?? null : null );

const preludeOf = ( rule: CSSRule ) => rule.cssText.slice( 0, rule.cssText.indexOf( "{" ) ).trim();

export const importContextOf = ( rule: CSSImportRule, mediaText = rule.media.mediaText ) => [
	...( rule.layerName === null ? [] : [ `@layer ${rule.layerName}`.trim() ] ),
	...( rule.supportsText ? [ `@supports (${rule.supportsText})` ] : [] ),
	...( mediaText ? [ `@media ${mediaText}` ] : [] )
];

const ruleTextOf = async ( rule: CSSRule, baseUrl: string ): Promise<string> => {
	if ( !( rule instanceof CSSImportRule ) ) return absolutizeCssUrls( rule.cssText, baseUrl );
	const text = rule.styleSheet ? await rulesTextOf( rule.styleSheet ) : null;
	return text ? wrapInContext( importContextOf( rule ), text ) : "";
};

export const rulesTextOf = async ( sheet: CSSStyleSheet ): Promise<string | null> => {
	const rules = await rulesOf( sheet );
	if ( !rules ) return null;
	const baseUrl = sheet.href ?? document.baseURI;
	const texts = await Promise.all( [ ...rules ].map( ( rule ) => ruleTextOf( rule, baseUrl ) ) );
	return texts.filter( Boolean ).join( "\n" );
};

const resolveNestedSelector = ( parentSelector: string | null, selector: string ) => {
	if ( parentSelector === null ) return selector;
	const parent = `:is(${parentSelector})`;
	return selector.includes( "&" ) ? selector.replaceAll( "&", parent ) : `${parent} ${selector}`;
};

const hasChildRules = ( rule: CSSRule ): rule is CSSGroupingRule =>
	"cssRules" in rule && !( rule instanceof CSSKeyframesRule );

const ownerElementOf = ( sheet: CSSStyleSheet | null ) => {
	for ( let current = sheet; current; ) {
		if ( current.ownerNode instanceof Element ) return current.ownerNode;
		current = current.ownerRule?.parentStyleSheet ?? null;
	}
	return null;
};

export const walkStyleSheets = async (): Promise<StyleSheetWalk> => {
	const rules: WalkedRule[] = [];
	const unreadableSheets: string[] = [];
	const refetchedSheets: RefetchedSheet[] = [];

	const rulesOfSheet = async ( sheet: CSSStyleSheet, place: SheetPlace | null ) => {
		const readable = readableRulesOf( sheet );
		if ( readable || !sheet.href ) return readable;
		const refetched = await refetchedCopyOf( sheet.href );
		if ( !refetched ) return null;
		refetchedSheets.push( { ...refetched, sheet, place } );
		return refetched.copy.cssRules;
	};

	const walkSheet = async (
		sheet: CSSStyleSheet,
		context: string[],
		root: Document | ShadowRoot,
		place: SheetPlace | null
	) => {
		if ( sheet.disabled || isOwnSheet( sheet ) ) return;
		const sheetRules = await rulesOfSheet( sheet, place );
		if ( !sheetRules ) {
			unreadableSheets.push( sheet.href ?? "inline style sheet" );
			return;
		}
		await walkRules( sheetRules, {
			context,
			parentSelector: null,
			baseUrl: sheet.href ?? document.baseURI,
			root
		} );
	};

	const walkRules = async ( ruleList: CSSRuleList, state: WalkState ) => {
		for ( const rule of ruleList ) {
			if ( rule instanceof CSSImportRule ) {
				if ( rule.styleSheet ) {
					const context = [ ...state.context, ...importContextOf( rule ) ];
					const owner = ownerElementOf( rule.parentStyleSheet );
					await walkSheet(
						rule.styleSheet,
						context,
						state.root,
						owner ? { kind: "import", rule, owner, context } : null
					);
				}
			} else if ( rule instanceof CSSStyleRule ) {
				const selector = resolveNestedSelector( state.parentSelector, rule.selectorText );
				rules.push( {
					rule,
					selector,
					context: state.context,
					baseUrl: state.baseUrl,
					root: state.root
				} );
				await walkRules( rule.cssRules, { ...state, parentSelector: selector } );
			} else if ( hasChildRules( rule ) ) {
				await walkRules( rule.cssRules, {
					...state,
					context: [ ...state.context, preludeOf( rule ) ]
				} );
			} else {
				rules.push( {
					rule,
					selector: "style" in rule ? state.parentSelector : null,
					context: state.context,
					baseUrl: state.baseUrl,
					root: state.root
				} );
			}
		}
	};

	for ( const root of [ document, ...allShadowRoots() ] ) {
		for ( const sheet of [ ...root.styleSheets, ...root.adoptedStyleSheets ] ) {
			const owner = sheet.ownerNode;
			await walkSheet(
				sheet,
				[],
				root,
				owner instanceof HTMLLinkElement ? { kind: "link", link: owner } : null
			);
		}
	}
	return { rules, unreadableSheets, refetchedSheets };
};

export const styleOf = ( rule: CSSRule ) =>
	"style" in rule && rule.style instanceof CSSStyleDeclaration ? rule.style : null;

export const wrapInContext = ( context: string[], css: string ) =>
	context.reduceRight( ( inner, prelude ) => `${prelude} {\n${indent( inner )}\n}`, css );

export const indent = ( css: string ) =>
	css.split( "\n" ).map( ( line ) => ( line ? `\t${line}` : line ) ).join( "\n" );
