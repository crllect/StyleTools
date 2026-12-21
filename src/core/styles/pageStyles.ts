import { allShadowRoots } from "../frames/shadowRoots";
import { htmlElement } from "../html";
import { markOwnSheet } from "./ownSheets";

export type PageStyles = ReturnType<typeof createPageStyles>;

export type ShadowCss = ( root: ShadowRoot ) => string;

const styleIdPrefix = "st-";
const settleStyleName = "settle";
const settleCss = "*, *::before, *::after { transition: none !important; }";
const shadowSyncIntervalMs = 1000;

export const createPageStyles = () => {
	const wanted = new Map<string, HTMLStyleElement>();
	const wantedInShadows = new Map<string, ShadowCss>();
	const shadowSheets = new WeakMap<ShadowRoot, Map<string, CSSStyleSheet>>();
	const touchedRoots = new Set<ShadowRoot>();
	let shadowSyncTimer: ReturnType<typeof setInterval> | null = null;

	const parentForStyles = () => document.head ?? document.documentElement;

	const reinsertRemoved = () => {
		for ( const style of wanted.values() ) {
			if ( !style.isConnected ) parentForStyles().append( style );
		}
	};

	const guard = new MutationObserver( reinsertRemoved );

	const watchParents = () => {
		guard.disconnect();
		guard.observe( document.documentElement, { childList: true } );
		if ( document.head ) guard.observe( document.head, { childList: true } );
	};

	const createStyle = ( name: string ) => {
		const style = htmlElement( "style" );
		style.id = styleIdPrefix + name;
		wanted.set( name, style );
		parentForStyles().append( style );
		watchParents();
		return style;
	};

	const sheetsOf = ( root: ShadowRoot ) => {
		const sheets = shadowSheets.get( root ) ?? new Map<string, CSSStyleSheet>();
		shadowSheets.set( root, sheets );
		return sheets;
	};

	const syncRoot = ( root: ShadowRoot ) => {
		const sheets = sheetsOf( root );
		for ( const [ name, cssFor ] of wantedInShadows ) {
			const css = cssFor( root );
			const existing = sheets.get( name );
			if ( !css ) {
				if ( existing ) {
					root.adoptedStyleSheets = root.adoptedStyleSheets.filter( ( sheet ) =>
						sheet !== existing
					);
				}
				sheets.delete( name );
				continue;
			}
			const sheet = existing ?? markOwnSheet( new CSSStyleSheet() );
			sheet.replaceSync( css );
			if ( !root.adoptedStyleSheets.includes( sheet ) ) {
				root.adoptedStyleSheets = [ ...root.adoptedStyleSheets, sheet ];
			}
			sheets.set( name, sheet );
			touchedRoots.add( root );
		}
	};

	const removeFromShadows = ( name: string ) => {
		for ( const root of touchedRoots ) {
			const sheet = sheetsOf( root ).get( name );
			if ( !sheet ) continue;
			root.adoptedStyleSheets = root.adoptedStyleSheets.filter( ( adopted ) =>
				adopted !== sheet
			);
			sheetsOf( root ).delete( name );
		}
	};

	const syncShadows = () => allShadowRoots().forEach( syncRoot );

	const keepShadowsInSync = () => {
		if ( wantedInShadows.size > 0 && shadowSyncTimer === null ) {
			shadowSyncTimer = setInterval( syncShadows, shadowSyncIntervalMs );
		}
		if ( wantedInShadows.size === 0 && shadowSyncTimer !== null ) {
			clearInterval( shadowSyncTimer );
			shadowSyncTimer = null;
		}
	};

	const set = ( name: string, css: string ) => {
		const style = wanted.get( name ) ?? createStyle( name );
		if ( style.textContent !== css ) style.textContent = css;
		if ( !style.isConnected ) parentForStyles().append( style );
	};

	const setInShadowRoots = ( name: string, cssFor: ShadowCss ) => {
		wantedInShadows.set( name, cssFor );
		syncShadows();
		keepShadowsInSync();
	};

	const setEverywhere = ( name: string, css: string ) => {
		set( name, css );
		setInShadowRoots( name, () => css );
	};

	const remove = ( name: string ) => {
		wanted.get( name )?.remove();
		wanted.delete( name );
		if ( wanted.size === 0 ) guard.disconnect();
		if ( wantedInShadows.delete( name ) ) removeFromShadows( name );
		keepShadowsInSync();
	};

	const removeAll = () => {
		for ( const name of [ ...wanted.keys(), ...wantedInShadows.keys() ] ) remove( name );
		document
			.querySelectorAll( `style[id^="${styleIdPrefix}"]` )
			.forEach( ( style ) => style.remove() );
	};

	const suppressTransitionsBriefly = () => {
		setEverywhere( settleStyleName, settleCss );
		requestAnimationFrame( () => requestAnimationFrame( () => remove( settleStyleName ) ) );
	};

	return { set, setInShadowRoots, setEverywhere, remove, removeAll, suppressTransitionsBriefly };
};
