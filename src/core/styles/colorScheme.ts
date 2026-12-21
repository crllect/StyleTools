import type { ColorScheme } from "../../shared/color/colorScheme";
import { colorSchemeEventName, forcedQueryOf, mentionsColorScheme, schemeStylesChangedEventName } from "../../shared/color/colorScheme";
import { allShadowRoots, shadowRootOf } from "../frames/shadowRoots";
import { isOwnSheet, markOwnSheet } from "./ownSheets";
import { createSchemeReplacements, isSchemeReplacement } from "./schemeReplacements";

type Scope = Document | ShadowRoot;

type AdoptedState = { count: number; last: CSSStyleSheet | undefined };

const mediaAttributeSelector = "link[media], style[media], source[media]";
const styleCarriers = "style, link, source";
const maxScannedDescendants = 500;

const readableRules = ( sheet: CSSStyleSheet ) => {
	try {
		return sheet.cssRules;
	} catch {
		return null;
	}
};

const mediaListsIn = ( rules: CSSRuleList | null ): MediaList[] =>
	[ ...rules ?? [] ].flatMap( ( rule ) => {
		if ( rule instanceof CSSImportRule ) {
			return [
				rule.media,
				...( rule.styleSheet ? mediaListsIn( readableRules( rule.styleSheet ) ) : [] )
			];
		}
		const own = rule instanceof CSSMediaRule ? [ rule.media ] : [];
		return "cssRules" in rule && rule.cssRules instanceof CSSRuleList
			? [ ...own, ...mediaListsIn( rule.cssRules ) ]
			: own;
	} );

const sheetsIn = ( scope: Scope ) =>
	[ ...scope.styleSheets, ...scope.adoptedStyleSheets ].filter( ( sheet ) =>
		!isOwnSheet( sheet )
	);

const adoptedStateOf = ( scope: Scope ): AdoptedState => {
	const sheets = scope.adoptedStyleSheets.filter( ( sheet ) => !isOwnSheet( sheet ) );
	return { count: sheets.length, last: sheets.at( -1 ) };
};

const hostsShadowRoot = ( element: Element ) => {
	if ( shadowRootOf( element ) ) return true;
	const walker = document.createTreeWalker( element, NodeFilter.SHOW_ELEMENT );
	for (
		let scanned = 0, node = walker.nextNode();
		node && scanned < maxScannedDescendants;
		scanned++, node = walker.nextNode()
	) {
		if ( node instanceof Element && node.localName.includes( "-" ) && shadowRootOf( node ) ) {
			return true;
		}
	}
	return false;
};

const addsStyles = ( node: Node ) =>
	node instanceof Element
	&& !isSchemeReplacement( node )
	&& ( node.matches( styleCarriers )
		|| node.querySelector( styleCarriers ) !== null
		|| hostsShadowRoot( node ) );

const touchesStyles = ( record: MutationRecord ) =>
	( record.target instanceof Element
		&& !isSchemeReplacement( record.target )
		&& record.target.matches( styleCarriers ) )
	|| [ ...record.addedNodes ].some( addsStyles )
	|| [ ...record.removedNodes ].some( ( node ) => node instanceof HTMLLinkElement );

const declaresBothSchemes = () => {
	const declared = [
		getComputedStyle( document.documentElement ).colorScheme,
		document.querySelector( "meta[name='color-scheme']" )?.getAttribute( "content" ) ?? ""
	]
		.join( " " );
	return /\blight\b/.test( declared ) && /\bdark\b/.test( declared );
};

export type ColorSchemeSwitch = ReturnType<typeof createColorSchemeSwitch>;

export const createColorSchemeSwitch = (
	onChange: ( forced: ColorScheme | null ) => void = () => {}
) => {
	const mediaLists = new Map<MediaList, string>();
	const attributes = new Map<Element, string>();
	const rootSheet = markOwnSheet( new CSSStyleSheet() );
	let adoptedSeen = new WeakMap<Scope, AdoptedState>();
	let observedRoots = new WeakSet<ShadowRoot>();
	let knownScopes: Scope[] = [];
	let watching: AbortController | null = null;
	let reapplyFrame: number | undefined;
	let watchFrame: number | undefined;
	let forced: ColorScheme | null = null;

	const rewrite = (
		original: string
	) => ( forced ? forcedQueryOf( original, forced ) : original );

	const applyToMediaList = ( list: MediaList ) => {
		if ( replacements.claims( list ) ) return;
		const original = mediaLists.get( list ) ?? list.mediaText;
		if ( !mentionsColorScheme( original ) ) return;
		mediaLists.set( list, original );
		list.mediaText = rewrite( original );
	};

	const applyToAttribute = ( element: Element ) => {
		const original = attributes.get( element ) ?? element.getAttribute( "media" ) ?? "";
		if ( !mentionsColorScheme( original ) ) return;
		attributes.set( element, original );
		element.setAttribute( "media", rewrite( original ) );
	};

	const applyToSheet = ( sheet: CSSStyleSheet ) =>
		mediaListsIn( readableRules( sheet ) ).forEach( applyToMediaList );

	const replacements = createSchemeReplacements( {
		originalMediaOf: ( list ) => mediaLists.get( list ) ?? list.mediaText,
		originalAttributeOf: ( element ) =>
			attributes.get( element ) ?? element.getAttribute( "media" ) ?? "",
		onInserted: ( style ) => {
			applyToAttribute( style );
			if ( style.sheet ) applyToSheet( style.sheet );
		}
	} );

	const applyRootScheme = () => {
		document.adoptedStyleSheets = document.adoptedStyleSheets.filter( ( sheet ) =>
			sheet !== rootSheet
		);
		if ( !forced || !declaresBothSchemes() ) return;
		rootSheet.replaceSync( `:root { color-scheme: ${forced} !important; }` );
		document.adoptedStyleSheets = [ ...document.adoptedStyleSheets, rootSheet ];
	};

	const announce = () => {
		applyRootScheme();
		document.dispatchEvent(
			new CustomEvent( colorSchemeEventName, { detail: forced ?? "none" } )
		);
	};

	const reapplySoon = () => {
		if ( reapplyFrame !== undefined || !forced ) return;
		reapplyFrame = requestAnimationFrame( () => {
			reapplyFrame = undefined;
			apply();
		} );
	};

	const observer = new MutationObserver( ( records ) => {
		if ( records.some( touchesStyles ) ) reapplySoon();
	} );

	const observeScopes = ( scopes: Scope[] ) => {
		for ( const scope of scopes ) {
			if ( !( scope instanceof ShadowRoot ) || observedRoots.has( scope ) ) continue;
			observedRoots.add( scope );
			observer.observe( scope, { childList: true, subtree: true } );
			scope.addEventListener( "load", reapplySoon, {
				capture: true,
				signal: watching?.signal
			} );
		}
	};

	const rememberAdopted = ( scopes: Scope[] ) =>
		scopes.forEach( ( scope ) => adoptedSeen.set( scope, adoptedStateOf( scope ) ) );

	const adoptedChanged = ( scope: Scope ) => {
		const seen = adoptedSeen.get( scope );
		const now = adoptedStateOf( scope );
		return !seen || seen.count !== now.count || seen.last !== now.last;
	};

	const watchAdopted = () => {
		watchFrame = requestAnimationFrame( watchAdopted );
		if ( reapplyFrame === undefined && knownScopes.some( adoptedChanged ) ) reapplySoon();
	};

	const apply = () => {
		if ( !forced ) return;
		const scopes: Scope[] = [ document, ...allShadowRoots() ];
		knownScopes = scopes;
		for ( const scope of scopes ) {
			scope.querySelectorAll( mediaAttributeSelector ).forEach( applyToAttribute );
			sheetsIn( scope ).forEach( applyToSheet );
		}
		announce();
		observeScopes( scopes );
		rememberAdopted( scopes );
		void replacements.apply( scopes );
	};

	const restore = () => {
		for ( const [ list, original ] of mediaLists ) list.mediaText = original;
		for ( const [ element, original ] of attributes ) element.setAttribute( "media", original );
		mediaLists.clear();
		attributes.clear();
	};

	const startWatching = () => {
		watching = new AbortController();
		const { signal } = watching;
		observer.observe( document, { childList: true, subtree: true } );
		document.addEventListener( "load", reapplySoon, { capture: true, signal } );
		document.addEventListener( schemeStylesChangedEventName, reapplySoon, { signal } );
		watchFrame = requestAnimationFrame( watchAdopted );
	};

	const stopWatching = () => {
		observer.disconnect();
		watching?.abort();
		watching = null;
		if ( reapplyFrame !== undefined ) cancelAnimationFrame( reapplyFrame );
		if ( watchFrame !== undefined ) cancelAnimationFrame( watchFrame );
		reapplyFrame = undefined;
		watchFrame = undefined;
		observedRoots = new WeakSet();
		adoptedSeen = new WeakMap();
		knownScopes = [];
	};

	const set = ( next: ColorScheme | null ) => {
		if ( next === forced ) return;
		const wasForced = forced !== null;
		forced = next;
		onChange( forced );
		if ( forced ) {
			if ( !wasForced ) startWatching();
			apply();
			return;
		}
		stopWatching();
		replacements.restore();
		restore();
		announce();
	};

	return { set, forced: () => forced };
};

export const systemColorScheme = (): ColorScheme =>
	matchMedia( "(prefers-color-scheme: dark)" ).matches ? "dark" : "light";
