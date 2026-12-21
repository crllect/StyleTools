import type { TracedCall } from "../shared/motion/motionSources";
import { isTracedCalls, motionTraceMarker } from "../shared/motion/motionSources";
import { runsScripts } from "./scriptableFrames";

const traceKey = "styleTools.motionTrace";

const startTrace = ( key: string, marker: string ) => {
	type Trace = {
		calls: Map<string, { kind: string; stack: string; count: number }>;
		restore: () => void;
	};
	const holder = window as unknown as Record<symbol, Trace | undefined>;
	const symbol = Symbol.for( key );
	holder[symbol]?.restore();
	const maxCalls = 200;
	const maxFrames = 8;
	const calls = new Map<string, { kind: string; stack: string; count: number }>();
	const owners = new WeakMap<CSSStyleDeclaration, Element>();
	const restorers: (() => void)[] = [];
	const isTraced = ( target: unknown ) =>
		target instanceof Element && target.closest( `[${marker}]` ) !== null;
	const note = ( kind: string ) => {
		const stack = ( new Error().stack ?? "" ).split( "\n" ).slice( 3, 3 + maxFrames ).join(
			"\n"
		);
		const known = calls.get( stack );
		if ( known ) {
			known.count++;
			if ( !known.kind.split( ", " ).includes( kind ) ) known.kind = `${known.kind}, ${kind}`;
		} else if ( calls.size < maxCalls ) {
			calls.set( stack, { kind, stack, count: 1 } );
		}
	};
	type Part = "value" | "get" | "set";
	const wrap = (
		target: object,
		name: string,
		part: Part,
		wrapper: ( original: Function ) => Function
	) => {
		const descriptor = Object.getOwnPropertyDescriptor( target, name );
		const original = descriptor?.[part];
		if ( !descriptor || typeof original !== "function" ) return;
		Object.defineProperty( target, name, { ...descriptor, [part]: wrapper( original ) } );
		restorers.push( () => Object.defineProperty( target, name, descriptor ) );
	};
	for ( const name of [ "setAttribute", "setAttributeNS", "removeAttribute" ] ) {
		wrap(
			Element.prototype,
			name,
			"value",
			( original ) =>
				function ( this: Element, ...args: unknown[] ) {
					if ( isTraced( this ) ) {
						note( `${name} ${String( args[name === "setAttributeNS" ? 1 : 0] )}` );
					}
					return original.apply( this, args );
				}
		);
	}
	wrap(
		Element.prototype,
		"animate",
		"value",
		( original ) =>
			function ( this: Element, ...args: unknown[] ) {
				if ( isTraced( this ) ) note( "animate" );
				return original.apply( this, args );
			}
	);
	for ( const prototype of [ HTMLElement.prototype, SVGElement.prototype ] ) {
		wrap( prototype, "style", "get", ( original ) =>
			function ( this: Element ) {
				const style = original.call( this ) as CSSStyleDeclaration;
				owners.set( style, this );
				return style;
			} );
	}
	const styleMethods = [ "setProperty", "removeProperty" ];
	for ( const name of styleMethods ) {
		wrap(
			CSSStyleDeclaration.prototype,
			name,
			"value",
			( original ) =>
				function ( this: CSSStyleDeclaration, ...args: unknown[] ) {
					if ( isTraced( owners.get( this ) ) ) note( `style ${String( args[0] )}` );
					return original.apply( this, args );
				}
		);
	}
	for ( const name of Object.getOwnPropertyNames( CSSStyleDeclaration.prototype ) ) {
		const descriptor = Object.getOwnPropertyDescriptor( CSSStyleDeclaration.prototype, name );
		if ( !descriptor?.set || styleMethods.includes( name ) ) continue;
		wrap(
			CSSStyleDeclaration.prototype,
			name,
			"set",
			( original ) =>
				function ( this: CSSStyleDeclaration, value: unknown ) {
					if ( isTraced( owners.get( this ) ) ) note( `style ${name}` );
					return original.call( this, value );
				}
		);
	}
	holder[symbol] = {
		calls,
		restore: () => {
			restorers.reverse().forEach( ( restore ) => restore() );
			holder[symbol] = undefined;
		}
	};
	return true;
};

const stopTrace = ( key: string ) => {
	type Trace = {
		calls: Map<string, { kind: string; stack: string; count: number }>;
		restore: () => void;
	};
	const holder = window as unknown as Record<symbol, Trace | undefined>;
	const trace = holder[Symbol.for( key )];
	if ( !trace ) return [];
	trace.restore();
	return [ ...trace.calls.values() ];
};

export const startMotionTrace = async (
	tabId: number,
	frameId: number
): Promise<TracedCall[]> => {
	if ( !await runsScripts( tabId, frameId ) ) return [];
	await chrome
		.scripting
		.executeScript( {
			target: { tabId, frameIds: [ frameId ] },
			world: "MAIN",
			args: [ traceKey, motionTraceMarker ],
			func: startTrace
		} )
		.catch( () => null );
	return [];
};

export const stopMotionTrace = async ( tabId: number, frameId: number ) => {
	if ( !await runsScripts( tabId, frameId ) ) return [];
	const [ result ] = await chrome
		.scripting
		.executeScript( {
			target: { tabId, frameIds: [ frameId ] },
			world: "MAIN",
			args: [ traceKey ],
			func: stopTrace
		} )
		.catch( () => [] );
	const calls: unknown = result?.result;
	return isTracedCalls( calls ) ? calls : [];
};
