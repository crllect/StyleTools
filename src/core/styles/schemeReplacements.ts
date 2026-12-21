import { mentionsColorScheme } from "../../shared/color/colorScheme";
import { sendRequest } from "../../shared/protocol";
import { htmlElement } from "../html";
import { absolutizeCssUrls } from "./cssText";
import { importContextOf, wrapInContext } from "./styleSheets";

type Scope = Document | ShadowRoot;

type UnreadableSheet = {
	sheet: CSSStyleSheet;
	href: string;
	context: () => string[];
	media: () => string;
	place: ( style: HTMLStyleElement ) => void;
	isStale: () => boolean;
	disable: () => () => void;
};

type Replacement = { isStale: () => boolean; restore: () => void };

export type SchemeReplacementOptions = {
	originalMediaOf: ( list: MediaList ) => string;
	originalAttributeOf: ( element: Element ) => string;
	onInserted: ( style: HTMLStyleElement ) => void;
};

const replacementAttribute = "data-st-scheme";
const ownFetchTimeoutMs = 4000;
const maxImportDepth = 8;
const hiddenMedia = "not all";
const quotedImport = /@import\s+(["'])(.*?)\1/gi;

const readableRules = ( sheet: CSSStyleSheet ) => {
	try {
		return sheet.cssRules;
	} catch {
		return null;
	}
};

export const isSchemeReplacement = ( node: Node ) =>
	node instanceof Element && node.hasAttribute( replacementAttribute );

export const absolutizeSheetText = ( css: string, baseUrl: string ) =>
	absolutizeCssUrls( css, baseUrl ).replace(
		quotedImport,
		( original, _quote: string, url: string ) =>
			URL.canParse( url, baseUrl )
				? `@import url("${new URL( url, baseUrl ).href}")`
				: original
	);

const fetchOwn = async ( href: string ) => {
	try {
		const response = await fetch( href, { signal: AbortSignal.timeout( ownFetchTimeoutMs ) } );
		return response.ok ? await response.text() : null;
	} catch {
		return null;
	}
};

const fetchText = async ( href: string ) =>
	await fetchOwn( href )
		?? ( window === window.top
			? await sendRequest( { type: "fetchSource", url: href } )
			: null );

export const createSchemeReplacements = (
	{ originalMediaOf, originalAttributeOf, onInserted }: SchemeReplacementOptions
) => {
	const texts = new Map<string, Promise<string | null>>();
	const replacements = new Map<CSSStyleSheet, Replacement>();
	const pendingIn = new WeakMap<CSSStyleSheet, number>();
	const claimedLists = new WeakSet<MediaList>();
	let generation = 0;

	const textOf = ( href: string ) => {
		const known = texts.get( href );
		if ( known ) return known;
		const text = fetchText( href );
		texts.set( href, text );
		return text;
	};

	const linkedSheet = ( link: HTMLLinkElement, sheet: CSSStyleSheet, href: string ) => ( {
		sheet,
		href,
		context: () => [],
		media: () => originalAttributeOf( link ),
		place: ( style: HTMLStyleElement ) => link.after( style ),
		isStale: () => !link.isConnected || link.sheet !== sheet,
		disable: () => {
			sheet.disabled = true;
			return () => sheet.disabled = false;
		}
	} );

	const importedSheet = (
		rule: CSSImportRule,
		sheet: CSSStyleSheet,
		href: string,
		owner: Element,
		outerContext: string[]
	) => ( {
		sheet,
		href,
		context:
			() => [ ...outerContext, ...importContextOf( rule, originalMediaOf( rule.media ) ) ],
		media: () => "",
		place: ( style: HTMLStyleElement ) => owner.before( style ),
		isStale: () =>
			!owner.isConnected || rule.parentStyleSheet === null || rule.styleSheet !== sheet,
		disable: () => {
			const shown = rule.media.mediaText;
			claimedLists.add( rule.media );
			rule.media.mediaText = hiddenMedia;
			return () => {
				claimedLists.delete( rule.media );
				rule.media.mediaText = shown;
			};
		}
	} );

	const unreadableIn = ( scope: Scope ) => {
		const found: UnreadableSheet[] = [];
		const visitImports = (
			sheet: CSSStyleSheet,
			owner: Element,
			context: string[],
			depth: number
		) => {
			for ( const rule of readableRules( sheet ) ?? [] ) {
				if (
					!( rule instanceof CSSImportRule )
					|| !rule.styleSheet
					|| depth >= maxImportDepth
				) {
					continue;
				}
				const imported = rule.styleSheet;
				if ( readableRules( imported ) ) {
					const importContext = [
						...context,
						...importContextOf( rule, originalMediaOf( rule.media ) )
					];
					visitImports( imported, owner, importContext, depth + 1 );
				} else if ( imported.href ) {
					found.push( importedSheet( rule, imported, imported.href, owner, context ) );
				}
			}
		};
		for ( const sheet of scope.styleSheets ) {
			const owner = sheet.ownerNode;
			if ( sheet.disabled || !( owner instanceof Element ) ) continue;
			if ( readableRules( sheet ) ) visitImports( sheet, owner, [], 0 );
			else if ( owner instanceof HTMLLinkElement && sheet.href ) {
				found.push( linkedSheet( owner, sheet, sheet.href ) );
			}
		}
		return found;
	};

	const replace = ( unreadable: UnreadableSheet, text: string ) => {
		const style = htmlElement( "style" );
		style.setAttribute( replacementAttribute, "" );
		const media = unreadable.media();
		if ( media ) style.setAttribute( "media", media );
		style.textContent = wrapInContext(
			unreadable.context(),
			absolutizeSheetText( text, unreadable.href )
		);
		unreadable.place( style );
		if ( !style.sheet ) {
			style.remove();
			return;
		}
		onInserted( style );
		const enable = unreadable.disable();
		replacements.set( unreadable.sheet, {
			isStale: unreadable.isStale,
			restore: () => {
				enable();
				style.remove();
			}
		} );
	};

	const replaceLater = async ( unreadable: UnreadableSheet, startedIn: number ) => {
		pendingIn.set( unreadable.sheet, startedIn );
		const text = await textOf( unreadable.href );
		if ( pendingIn.get( unreadable.sheet ) === startedIn ) pendingIn.delete( unreadable.sheet );
		if (
			startedIn !== generation
			|| !text
			|| !mentionsColorScheme( text )
			|| unreadable.isStale()
			|| replacements.has( unreadable.sheet )
		) {
			return;
		}
		replace( unreadable, text );
	};

	const dropStale = () => {
		for ( const [ sheet, replacement ] of replacements ) {
			if ( !replacement.isStale() ) continue;
			replacement.restore();
			replacements.delete( sheet );
		}
	};

	const apply = async ( scopes: Scope[] ) => {
		dropStale();
		const startedIn = generation;
		const waiting = scopes.flatMap( unreadableIn ).filter( ( unreadable ) =>
			!replacements.has( unreadable.sheet ) && pendingIn.get( unreadable.sheet ) !== startedIn
		);
		await Promise.all( waiting.map( ( unreadable ) => replaceLater( unreadable, startedIn ) ) );
	};

	const restore = () => {
		generation += 1;
		replacements.forEach( ( replacement ) => replacement.restore() );
		replacements.clear();
	};

	return { apply, restore, claims: ( list: MediaList ) => claimedLists.has( list ) };
};
