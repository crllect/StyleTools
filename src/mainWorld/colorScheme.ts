import type { ColorScheme } from "../shared/color/colorScheme";
import { colorSchemeEventName, forcedQueryOf, isColorScheme, mentionsColorScheme, schemeStylesChangedEventName } from "../shared/color/colorScheme";

type AnyFunction = ( ...args: unknown[] ) => unknown;

const installedKey = Symbol.for( "styleTools.colorScheme" );

const announceStyleChange = () =>
	document.dispatchEvent( new CustomEvent( schemeStylesChangedEventName ) );

const mentionsScheme = ( text: unknown ) => typeof text === "string" && mentionsColorScheme( text );

const watchStyleWrites = ( isForced: () => boolean ) => {
	const nativeThen = Promise.prototype.then;

	const afterCall = (
		owner: object | undefined,
		name: string,
		onCalled: ( args: unknown[], result: unknown ) => void
	) => {
		if ( !owner || !Object.hasOwn( owner, name ) ) return;
		const real: unknown = Reflect.get( owner, name );
		if ( typeof real !== "function" ) return;
		Reflect.set(
			owner,
			name,
			new Proxy( real as AnyFunction, {
				apply: ( target, thisArgument, args: unknown[] ) => {
					const result = Reflect.apply( target, thisArgument, args );
					if ( isForced() ) onCalled( args, result );
					return result;
				}
			} )
		);
	};

	const announceWhenMentioned = ( args: unknown[] ) => {
		if ( args.some( mentionsScheme ) ) announceStyleChange();
	};

	const announceWhenSettled = ( args: unknown[], result: unknown ) => {
		if ( !mentionsScheme( args[0] ) || !( result instanceof Promise ) ) return;
		Reflect.apply( nativeThen, result, [ () => {
			if ( isForced() ) announceStyleChange();
		}, () => {} ] );
	};

	const announceAdoptedSheets = ( owner: object ) => {
		const descriptor = Object.getOwnPropertyDescriptor( owner, "adoptedStyleSheets" );
		const realSet = descriptor?.set;
		if ( !descriptor || !realSet ) return;
		Object.defineProperty( owner, "adoptedStyleSheets", {
			...descriptor,
			set: new Proxy( realSet, {
				apply: ( target, thisArgument, args: unknown[] ) => {
					const result: unknown = Reflect.apply( target, thisArgument, args );
					if ( isForced() ) announceStyleChange();
					return result;
				}
			} )
		} );
	};

	afterCall( CSSStyleSheet.prototype, "insertRule", announceWhenMentioned );
	afterCall( CSSStyleSheet.prototype, "addRule", announceWhenMentioned );
	afterCall( CSSStyleSheet.prototype, "replaceSync", announceWhenMentioned );
	afterCall( CSSStyleSheet.prototype, "replace", announceWhenSettled );
	afterCall( CSSGroupingRule.prototype, "insertRule", announceWhenMentioned );
	afterCall( CSSStyleRule.prototype, "insertRule", announceWhenMentioned );
	afterCall( Element.prototype, "attachShadow", announceStyleChange );
	announceAdoptedSheets( Document.prototype );
	announceAdoptedSheets( ShadowRoot.prototype );
};

const installColorScheme = () => {
	const realMatchMedia = window.matchMedia;
	const matchesDescriptor = Object.getOwnPropertyDescriptor(
		MediaQueryList.prototype,
		"matches"
	);
	const realMatches = matchesDescriptor?.get;
	if ( !matchesDescriptor || !realMatches ) return;
	const queries = new WeakMap<MediaQueryList, string>();
	const lists = new Set<WeakRef<MediaQueryList>>();
	let forced: ColorScheme | null = null;

	const evaluate = ( query: string ) =>
		Boolean(
			Reflect.apply(
				realMatches,
				Reflect.apply( realMatchMedia, window, [
					forced ? forcedQueryOf( query, forced ) : query
				] ),
				[]
			)
		);

	window.matchMedia = new Proxy( realMatchMedia, {
		apply: ( target, thisArgument, args: [ string ] ) => {
			const list: MediaQueryList = Reflect.apply( target, thisArgument, args );
			const query = String( args[0] );
			if ( mentionsColorScheme( query ) ) {
				queries.set( list, query );
				lists.add( new WeakRef( list ) );
			}
			return list;
		}
	} );

	Object.defineProperty( MediaQueryList.prototype, "matches", {
		...matchesDescriptor,
		get: new Proxy( realMatches, {
			apply: ( target, list: MediaQueryList, args: [] ) => {
				const query = queries.get( list );
				return forced && query ? evaluate( query ) : Reflect.apply( target, list, args );
			}
		} )
	} );

	const liveLists = () =>
		[ ...lists ].flatMap( ( reference ) => {
			const list = reference.deref();
			if ( !list ) lists.delete( reference );
			return list ? [ list ] : [];
		} );

	watchStyleWrites( () => forced !== null );

	document.addEventListener( colorSchemeEventName, ( event ) => {
		const detail = event instanceof CustomEvent ? event.detail : null;
		const before = new Map( liveLists().map( ( list ) => [ list, list.matches ] ) );
		forced = isColorScheme( detail ) ? detail : null;
		for ( const [ list, matched ] of before ) {
			const matches = list.matches;
			if ( matches === matched ) continue;
			list.dispatchEvent(
				new MediaQueryListEvent( "change", { matches, media: list.media } )
			);
		}
	} );
};

if ( !Reflect.get( window, installedKey ) ) {
	Reflect.set( window, installedKey, true );
	installColorScheme();
}
