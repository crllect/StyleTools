import type { Framework, Token, TokenMode, TokenScan, TokenSuggestion } from "../../shared/tokens/tokens";
import { groupedPath, inferTokenType, isHslTriplet, isUnclearName, pathOfName } from "../../shared/tokens/tokens";
import { parseCssColor, toHex } from "../color/cssColor";
import { allElements } from "../frames/shadowRoots";
import { splitAtTopLevel } from "../styles/cssText";
import type { WalkedRule } from "../styles/styleSheets";
import { styleOf, walkStyleSheets } from "../styles/styleSheets";
import type { FrameworkSignals } from "./frameworks";
import { detectFrameworks, hiddenByFor, scalePathOf } from "./frameworks";
import type { UtilityToken } from "./utilities";
import { lastClassOf, themeNamesForClass, utilityTokenOf } from "./utilities";

type Declaration = {
	name: string;
	value: string;
	selector: string;
	conditions: string[];
	context: string[];
	root: Document | ShadowRoot;
};

export type TokenUsage = Map<string, Set<Element>>;

export type ScannedTokens = { scan: TokenScan; usage: TokenUsage };

const maxTokens = 3000;
const maxSuggestions = 200;
const rulesPerPause = 200;
const variableReference = /var\(\s*(--[\w-]+)/g;
const statePseudo =
	/::?(hover|focus-visible|focus-within|focus|active|visited|checked|disabled|before|after|placeholder|selection|marker|file-selector-button|first-line|first-letter)\b(\([^)]*\))?/g;
const cssWideKeyword = /^(inherit|initial|unset|revert|revert-layer|currentcolor)$/i;

const pause = () => new Promise( ( resolve ) => setTimeout( resolve, 0 ) );

const isRootScope = ( selector: string ) =>
	selector.split( "," ).every( ( part ) => /^(:root|:host|html)$/.test( part.trim() ) );

const conditionsOf = ( context: string[] ) =>
	context.filter( ( prelude ) => !prelude.startsWith( "@layer" ) );

const referencesIn = ( value: string ) =>
	[ ...value.matchAll( variableReference ) ].flatMap( (
		[ , name ]
	) => ( name ? [ name ] : [] ) );

const declaredPairsOf = ( style: CSSStyleDeclaration ) =>
	splitAtTopLevel( style.cssText, ( character ) => character === ";" ).parts.flatMap(
		( part ) => {
			const colon = part.indexOf( ":" );
			return colon === -1
				? []
				: [ [ part.slice( 0, colon ).trim(), part.slice( colon + 1 ) ] as const ];
		}
	);

const declarationsOf = ( { rule, selector, context, root }: WalkedRule ): Declaration[] => {
	const style = styleOf( rule );
	if ( !style || selector === null ) return [];
	return [ ...style ].filter( ( property ) => property.startsWith( "--" ) ).map( ( name ) => ( {
		name,
		value: style.getPropertyValue( name ).trim(),
		selector,
		conditions: conditionsOf( context ),
		context,
		root
	} ) );
};

const frameworkSignalsOf = (
	rules: WalkedRule[],
	declarations: Declaration[]
): FrameworkSignals => ( {
	declared: declarations,
	registeredProperties: rules.flatMap( ( { rule } ) =>
		rule instanceof CSSPropertyRule ? [ rule.name ] : []
	)
} );

const rootFontSize = () =>
	parseFloat( getComputedStyle( document.documentElement ).fontSize ) || 16;

const pixelsOf = ( value: string ) => {
	const match = /^(-?(?:\d*\.)?\d+)(px|rem|em)$/.exec( value.trim() );
	if ( !match ) return null;
	const amount = Number( match[1] );
	return match[2] === "px" ? amount : amount * rootFontSize();
};

const hexOf = ( value: string ) => {
	if ( cssWideKeyword.test( value.trim() ) ) return null;
	const parsed = parseCssColor( isHslTriplet( value ) ? `hsl(${value})` : value );
	return parsed ? toHex( parsed.rgb ) : null;
};

export const withEditedValue = ( token: Token, value: string ): Token => {
	const resolved =
		getComputedStyle( document.documentElement ).getPropertyValue( token.name ).trim()
		|| value;
	return {
		...token,
		value,
		resolved,
		hex: token.hex === null ? null : hexOf( resolved ),
		pixels: token.pixels === null ? null : pixelsOf( resolved )
	};
};

const firstMatch = ( root: Document | ShadowRoot, selector: string ) => {
	try {
		return root.querySelector( selector );
	} catch {
		return null;
	}
};

const scopeElementOf = ( { selector, root }: Declaration ) => {
	if ( !isRootScope( selector ) ) return firstMatch( root, selector );
	return root instanceof ShadowRoot ? root.host : document.documentElement;
};

const groupByName = ( declarations: Declaration[] ) => {
	const groups = new Map<string, Declaration[]>();
	for ( const declaration of declarations ) {
		groups.set( declaration.name, [ ...groups.get( declaration.name ) ?? [], declaration ] );
	}
	return [ ...groups.values() ];
};

const resolvedValueOf = ( declaration: Declaration ) => {
	const { name, value } = declaration;
	if ( !value.includes( "var(" ) ) return value;
	const element = scopeElementOf( declaration );
	const computed = element ? getComputedStyle( element ).getPropertyValue( name ).trim() : "";
	return computed || value;
};

const mainDeclarationOf = ( declarations: Declaration[] ) =>
	declarations.find( ( { selector, conditions } ) =>
		conditions.length === 0 && isRootScope( selector )
	)
		?? declarations.find( ( { conditions } ) => conditions.length === 0 )
		?? declarations[0];

const isSupportsOnly = ( conditions: string[] ) =>
	conditions.length > 0
	&& conditions.every( ( condition ) => condition.startsWith( "@supports" ) );

const isSupportsFallback = ( declaration: Declaration, all: Declaration[] ) =>
	isSupportsOnly( declaration.conditions )
	&& all.some( ( other ) =>
		other.selector === declaration.selector && !isSupportsOnly( other.conditions )
	);

const distinctModes = ( modes: TokenMode[] ) => {
	const seen = new Set<string>();
	return modes.filter( ( mode ) => {
		const key = JSON.stringify( mode );
		if ( seen.has( key ) ) return false;
		seen.add( key );
		return true;
	} );
};

const tokenOfName = (
	declarations: Declaration[],
	frameworks: Framework[],
	hiddenBy: ( declaration: Declaration ) => string | null
): Token | null => {
	const main = mainDeclarationOf( declarations );
	if ( !main ) return null;
	const resolved = resolvedValueOf( main );
	const hex = hexOf( resolved );
	const namePath = scalePathOf( main.name, frameworks ) ?? pathOfName( main.name );
	const type = inferTokenType( namePath, resolved, hex !== null );
	const modes = distinctModes(
		declarations
			.filter( ( declaration ) => declaration !== main && declaration.value !== main.value )
			.filter( ( declaration ) => !isSupportsFallback( declaration, declarations ) )
			.map( ( { selector, conditions, value } ) => ( { selector, conditions, value } ) )
	);
	return {
		name: main.name,
		path: groupedPath( namePath, type ),
		type,
		value: main.value,
		resolved,
		hex,
		pixels: type === "dimension" ? pixelsOf( resolved ) : null,
		modes,
		usage: 0,
		source: "variable",
		hiddenBy: declarations.map( hiddenBy ).find( Boolean ) ?? null
	};
};

const tokenOfUtility = ( { name, path, value }: UtilityToken ): Token => {
	const hex = hexOf( value );
	const type = inferTokenType( path, value, hex !== null );
	return {
		name,
		path,
		type,
		value,
		resolved: value,
		hex,
		pixels: type === "dimension" ? pixelsOf( value ) : null,
		modes: [],
		usage: 0,
		source: "utility",
		hiddenBy: null
	};
};

const matchingElements = ( selector: string, root: Document | ShadowRoot ) => {
	const cleaned = selector.replace( statePseudo, "" ).trim();
	if ( !cleaned ) return [];
	if ( cleaned.includes( ":host" ) && root instanceof ShadowRoot ) return [ root.host ];
	try {
		return [ ...root.querySelectorAll( cleaned ) ];
	} catch {
		return [];
	}
};

const addUsage = ( usage: TokenUsage, name: string, elements: Iterable<Element> ) => {
	const used = usage.get( name ) ?? new Set<Element>();
	for ( const element of elements ) used.add( element );
	usage.set( name, used );
};

const spreadThroughAliases = ( usage: TokenUsage, aliases: Map<string, Set<string>> ) => {
	const visit = ( name: string, elements: Set<Element>, seen: Set<string> ) => {
		for ( const target of aliases.get( name ) ?? [] ) {
			if ( seen.has( target ) ) continue;
			seen.add( target );
			addUsage( usage, target, elements );
			visit( target, elements, seen );
		}
	};
	for ( const [ name, elements ] of [ ...usage ] ) {
		visit( name, new Set( elements ), new Set( [ name ] ) );
	}
};

const suggestionKeyOf = ( token: Token ) => {
	if ( token.type === "color" && token.hex ) return `color ${token.hex}`;
	if ( token.type === "dimension" && token.pixels !== null ) return `dimension ${token.pixels}`;
	return null;
};

const suggestionOf = ( members: Token[], usage: TokenUsage ): TokenSuggestion | null => {
	const [ first ] = members;
	if ( !first ) return null;
	const users = new Set( members.flatMap( ( { name } ) => [ ...usage.get( name ) ?? [] ] ) );
	const isColor = first.type === "color";
	return {
		value: isColor ? first.hex ?? first.resolved : `${first.pixels}px`,
		type: isColor ? "color" : "dimension",
		hex: isColor ? first.hex : null,
		pixels: isColor ? null : first.pixels,
		names: members.map( ( { name } ) => name ),
		usage: users.size
	};
};

const suggestionsOf = ( tokens: Token[], usage: TokenUsage ) => {
	const unclear = tokens.filter( ( token ) =>
		token.source === "variable" && token.hiddenBy === null && isUnclearName( token.name )
	);
	const groups = Map.groupBy( unclear, suggestionKeyOf );
	groups.delete( null );
	return [ ...groups.values() ]
		.flatMap( ( members ) => {
			const suggestion = suggestionOf( members, usage );
			return suggestion && suggestion.usage > 0 ? [ suggestion ] : [];
		} )
		.sort( ( first, second ) => second.usage - first.usage )
		.slice( 0, maxSuggestions );
};

export const scanTokens = async (
	isOwnElement: ( element: Element ) => boolean
): Promise<ScannedTokens> => {
	const { rules, unreadableSheets } = await walkStyleSheets();
	const declarations = rules.flatMap( declarationsOf );
	const frameworks = detectFrameworks( frameworkSignalsOf( rules, declarations ) );
	const hiddenBy = hiddenByFor( frameworks );
	const usage: TokenUsage = new Map();
	const aliases = new Map<string, Set<string>>();
	const utilityTokens = new Map<string, Token>();
	const tokenNamesOfClass = new Map<string, Set<string>>();
	const readsUtilities = frameworks.includes( "Tailwind v3" );

	for ( const [ index, walked ] of rules.entries() ) {
		if ( index % rulesPerPause === 0 ) await pause();
		const style = styleOf( walked.rule );
		if ( !style || walked.selector === null ) continue;
		const used = new Set<string>();
		for ( const [ property, value ] of declaredPairsOf( style ) ) {
			const references = referencesIn( value );
			if ( property.startsWith( "--" ) ) {
				aliases.set(
					property,
					new Set( [ ...aliases.get( property ) ?? [], ...references ] )
				);
			} else references.forEach( ( name ) => used.add( name ) );
		}
		if ( used.size > 0 ) {
			const elements = matchingElements( walked.selector, walked.root ).filter( ( element ) =>
				!isOwnElement( element )
			);
			used.forEach( ( name ) => addUsage( usage, name, elements ) );
		}
		const className = readsUtilities ? lastClassOf( walked.selector ) : null;
		const utilityToken = className ? utilityTokenOf( className, style ) : null;
		if ( className && utilityToken ) {
			if ( !utilityToken.isNegative || !utilityTokens.has( utilityToken.name ) ) {
				utilityTokens.set( utilityToken.name, tokenOfUtility( utilityToken ) );
			}
			tokenNamesOfClass.set( className, new Set( [ utilityToken.name ] ) );
		}
	}

	for ( const element of allElements() ) {
		if ( isOwnElement( element ) ) continue;
		for ( const className of element.classList ) {
			const names = tokenNamesOfClass.get( className )
				?? ( readsUtilities ? [] : themeNamesForClass( className ) );
			for ( const name of names ) addUsage( usage, name, [ element ] );
		}
	}
	spreadThroughAliases( usage, aliases );

	const variableTokens = groupByName( declarations ).flatMap( ( group ) => {
		const token = tokenOfName( group, frameworks, hiddenBy );
		return token ? [ token ] : [];
	} );
	const allTokens = [ ...variableTokens, ...utilityTokens.values() ];
	const tokens = allTokens.slice( 0, maxTokens ).map( ( token ) => ( {
		...token,
		usage: usage.get( token.name )?.size ?? 0
	} ) );
	return {
		scan: {
			url: location.href,
			frameworks,
			tokens,
			usesByName: Object.fromEntries(
				[ ...usage ].map( ( [ name, elements ] ) => [ name, elements.size ] )
			),
			suggestions: suggestionsOf( variableTokens, usage ),
			unreadableSheets: unreadableSheets.length,
			capped: allTokens.length > maxTokens
		},
		usage
	};
};
