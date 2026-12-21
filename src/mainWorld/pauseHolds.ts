import { frameAnnouncementKey, frameQuestionKey } from "../shared/frames/frames";
import { isRecord } from "../shared/persistenceProtocol";

export type PauseHoldsOptions = {
	isFrozen: () => boolean;
	isUnwrapped: () => boolean;
	defer: ( run: () => void, key?: unknown ) => void;
	cancel: ( key: unknown ) => void;
};

type AnyFunction = ( ...args: unknown[] ) => unknown;
type Constructor = new ( ...args: unknown[] ) => object;
type HeldObserver = { records: unknown[]; deliveries: unknown[][] };

const xhrEvents = [
	"readystatechange",
	"progress",
	"load",
	"error",
	"abort",
	"timeout",
	"loadend"
];
const readerEvents = [ "loadstart", "progress", "load", "error", "abort", "loadend" ];
const socketEvents = [ "message", "error", "open", "close" ];
const messageEvents = [ "message", "messageerror" ];
const workerEvents = [ "message", "messageerror", "error" ];
const latestOnlyEvents = [ "readystatechange", "progress" ];
const bodyReads = [ "text", "json", "arrayBuffer", "blob", "formData", "bytes" ];
const subtleOperations = [
	"digest",
	"encrypt",
	"decrypt",
	"sign",
	"verify",
	"generateKey",
	"deriveKey",
	"deriveBits",
	"importKey",
	"exportKey",
	"wrapKey",
	"unwrapKey"
];
const observerNames = [
	"IntersectionObserver",
	"ResizeObserver",
	"MutationObserver",
	"PerformanceObserver"
];

const hasTransfer = ( options: unknown ) => {
	const transfer = isRecord( options ) ? options.transfer : options;
	return Array.isArray( transfer ) && transfer.length > 0;
};

const isObject = ( value: unknown ): value is object => typeof value === "object" && value !== null;

const prototypeOf = ( name: string ): object | undefined => {
	const owner: unknown = Reflect.get( globalThis, name );
	const prototype: unknown = typeof owner === "function"
		? Reflect.get( owner, "prototype" )
		: null;
	return isObject( prototype ) ? prototype : undefined;
};

const isFrameHandshake = ( data: unknown ) =>
	isRecord( data ) && ( frameAnnouncementKey in data || frameQuestionKey in data );

const isHeldElementLoad = ( target: EventTarget | null ) =>
	target instanceof HTMLImageElement || target instanceof HTMLScriptElement;

export const createPauseHolds = (
	{ isFrozen, isUnwrapped, defer, cancel }: PauseHoldsOptions
) => {
	const RealPromise = Promise;
	const nativeThen = Promise.prototype.then;
	const realAddEventListener = EventTarget.prototype.addEventListener;
	const realDispatchEvent = EventTarget.prototype.dispatchEvent;
	const realStructuredClone = structuredClone;
	let thawGate: { promise: Promise<void>; open: () => void } | null = null;

	const thawed = () => {
		if ( !thawGate ) {
			let open = () => {};
			const promise = new RealPromise<void>( ( resolve ) => open = resolve );
			thawGate = { promise, open };
		}
		return thawGate.promise;
	};

	const afterThaw = <Value>( run: () => Value ): Promise<Value> =>
		Reflect.apply( nativeThen, thawed(), [ run ] );

	const replace = (
		owner: object | undefined,
		name: string,
		apply: ProxyHandler<AnyFunction>["apply"]
	) => {
		if ( !owner ) return;
		const real: unknown = Reflect.get( owner, name );
		if ( typeof real !== "function" ) return;
		Reflect.set( owner, name, new Proxy( real as AnyFunction, { apply } ) );
	};

	const proxyConstructor = (
		name: string,
		construct: NonNullable<ProxyHandler<Constructor>["construct"]>
	) => {
		const Real: unknown = Reflect.get( window, name );
		const prototype = prototypeOf( name );
		if ( typeof Real !== "function" ) return undefined;
		const proxy = new Proxy( Real as Constructor, { construct } );
		if ( prototype && Reflect.get( prototype, "constructor" ) === Real ) {
			Reflect.defineProperty( prototype, "constructor", {
				value: proxy,
				writable: true,
				enumerable: false,
				configurable: true
			} );
		}
		Reflect.set( window, name, proxy );
		return prototype;
	};

	const replaceConstructor = ( name: string, onConstruct: ( instance: object ) => void ) =>
		proxyConstructor( name, ( target, args, newTarget ) => {
			const instance = Reflect.construct( target, args, newTarget );
			onConstruct( instance );
			return instance;
		} );

	const collapseKeys = new WeakMap<EventTarget, Map<string, object>>();
	const collapseKeyOf = ( target: EventTarget, type: string ) => {
		const keys = collapseKeys.get( target ) ?? new Map<string, object>();
		collapseKeys.set( target, keys );
		const key = keys.get( type ) ?? {};
		keys.set( type, key );
		return key;
	};

	const cloneOf = ( event: Event ): Event => {
		try {
			const EventType: unknown = Object.getPrototypeOf( event )?.constructor;
			return Reflect.construct( EventType as typeof Event, [ event.type, event ] );
		} catch {
			return new Event( event.type, event );
		}
	};

	const holdEvent = ( event: Event ) => {
		const target = event.target;
		if ( !isFrozen() || !event.isTrusted || !target ) return;
		event.stopImmediatePropagation();
		const clone = cloneOf( event );
		const dispatch = () => void Reflect.apply( realDispatchEvent, target, [ clone ] );
		if ( latestOnlyEvents.includes( event.type ) ) {
			defer(
				dispatch,
				collapseKeyOf( target, event.type )
			);
		} else defer( dispatch );
	};

	const gateEvents = ( target: unknown, types: string[] ) => {
		if ( !( target instanceof EventTarget ) ) return;
		types.forEach( ( type ) =>
			Reflect.apply( realAddEventListener, target, [ type, holdEvent ] )
		);
	};

	const gateConstructed = ( name: string, types: string[] ) =>
		replaceConstructor( name, ( instance ) => gateEvents( instance, types ) );

	const gateEventSourceTypes = () => {
		const gatedTypes = new WeakMap<object, Set<string>>();
		replace( prototypeOf( "EventSource" ), "addEventListener", ( target, source, args ) => {
			const type = args[0];
			if ( source instanceof EventTarget && typeof type === "string" ) {
				const types = gatedTypes.get( source ) ?? new Set( socketEvents );
				gatedTypes.set( source, types );
				if ( !types.has( type ) ) {
					types.add( type );
					gateEvents( source, [ type ] );
				}
			}
			return Reflect.apply( target, source, args );
		} );
	};

	const gateEventTargets = () => {
		gateConstructed( "XMLHttpRequest", xhrEvents );
		gateConstructed( "WebSocket", socketEvents );
		gateConstructed( "EventSource", socketEvents );
		gateConstructed( "Worker", workerEvents );
		gateConstructed( "BroadcastChannel", messageEvents );
		gateConstructed( "FileReader", readerEvents );
		gateConstructed( "Image", [ "load", "error" ] );
		replaceConstructor(
			"SharedWorker",
			( worker ) => gateEvents( Reflect.get( worker, "port" ), messageEvents )
		);
		replaceConstructor( "MessageChannel", ( channel ) => {
			gateEvents( Reflect.get( channel, "port1" ), messageEvents );
			gateEvents( Reflect.get( channel, "port2" ), messageEvents );
		} );
		gateEventSourceTypes();
		window.addEventListener( "message", ( event ) => {
			if ( isFrozen() && !isFrameHandshake( event.data ) ) holdEvent( event );
		}, { capture: true } );
		[ "load", "error" ].forEach( ( type ) =>
			document.addEventListener( type, ( event ) => {
				if ( isFrozen() && isHeldElementLoad( event.target ) ) holdEvent( event );
			}, { capture: true } )
		);
	};

	const holdPortMessages = () => {
		replace( prototypeOf( "MessagePort" ), "postMessage", ( target, port, args ) => {
			if ( !isFrozen() || hasTransfer( args[1] ) ) return Reflect.apply( target, port, args );
			const message: unknown = realStructuredClone( args[0] );
			defer( () => Reflect.apply( target, port, [ message ] ) );
			return undefined;
		} );
	};

	const holdSettled = ( promise: Promise<unknown> ) =>
		Reflect.apply( nativeThen, promise, [
			( value: unknown ) => ( isFrozen() ? afterThaw( () => value ) : value ),
			( error: unknown ) => {
				if ( !isFrozen() ) throw error;
				return afterThaw( () => {
					throw error;
				} );
			}
		] );

	const holdResults = ( owner: object | undefined, names: string[] ) =>
		names.forEach( ( name ) =>
			replace( owner, name, ( target, thisArg, args ) => {
				const result: unknown = Reflect.apply( target, thisArg, args );
				return result instanceof RealPromise ? holdSettled( result ) : result;
			} )
		);

	const holdCallback = ( callback: unknown ) => {
		if ( typeof callback !== "function" ) return callback;
		return ( ...args: unknown[] ) => {
			const run = () => Reflect.apply( callback, undefined, args );
			if ( isFrozen() ) defer( run );
			else return run();
		};
	};

	const holdPromiseSources = () => {
		holdResults( window, [ "fetch", "createImageBitmap" ] );
		holdResults( prototypeOf( "Response" ), bodyReads );
		holdResults( prototypeOf( "Request" ), bodyReads );
		holdResults( prototypeOf( "Blob" ), [ "text", "arrayBuffer", "bytes" ] );
		holdResults( prototypeOf( "ReadableStreamDefaultReader" ), [ "read" ] );
		holdResults( prototypeOf( "ReadableStreamBYOBReader" ), [ "read" ] );
		holdResults( prototypeOf( "HTMLImageElement" ), [ "decode" ] );
		holdResults( prototypeOf( "OffscreenCanvas" ), [ "convertToBlob" ] );
		holdResults( prototypeOf( "FontFace" ), [ "load" ] );
		holdResults( prototypeOf( "FontFaceSet" ), [ "load" ] );
		holdResults( prototypeOf( "Cache" ), [ "match", "matchAll", "keys" ] );
		holdResults( prototypeOf( "CacheStorage" ), [ "match", "has", "open", "keys" ] );
		holdResults( prototypeOf( "SubtleCrypto" ), subtleOperations );
		holdResults( prototypeOf( "Scheduler" ), [ "yield" ] );
		replace(
			prototypeOf( "HTMLCanvasElement" ),
			"toBlob",
			( target, canvas, args ) =>
				Reflect.apply( target, canvas, [ holdCallback( args[0] ), ...args.slice( 1 ) ] )
		);
	};

	const holdPostedTasks = () =>
		replace( prototypeOf( "Scheduler" ), "postTask", ( target, scheduler, args ) => {
			const [ callback, ...rest ] = args;
			if ( typeof callback !== "function" || isUnwrapped() ) {
				return Reflect.apply( target, scheduler, args );
			}
			const run = () => Reflect.apply( callback, undefined, [] );
			return Reflect.apply( target, scheduler, [
				() => ( isFrozen() ? afterThaw( run ) : run() ),
				...rest
			] );
		} );

	const holdIdleCallbacks = () => {
		const realRequest = window.requestIdleCallback;
		const realCancel = window.cancelIdleCallback;
		if ( typeof realRequest !== "function" || typeof realCancel !== "function" ) return;
		const realHandles = new Map<number, number>();
		const keyOf = ( handle: number ) => `idle ${handle}`;

		const schedule = ( callback: AnyFunction, options: unknown, handle?: number ): number => {
			let ownHandle = handle ?? 0;
			const realHandle: number = Reflect.apply( realRequest, window, [
				( deadline: IdleDeadline ) => {
					realHandles.delete( ownHandle );
					if ( isFrozen() ) {
						defer( () => schedule( callback, options, ownHandle ), keyOf( ownHandle ) );
					} else Reflect.apply( callback, window, [ deadline ] );
				},
				options
			] );
			ownHandle = handle ?? realHandle;
			realHandles.set( ownHandle, realHandle );
			return ownHandle;
		};

		window.requestIdleCallback = new Proxy( realRequest, {
			apply: ( target, thisArg, args: unknown[] ) => {
				const [ callback, options ] = args;
				if ( typeof callback !== "function" || isUnwrapped() ) {
					return Reflect.apply( target, thisArg, args );
				}
				return schedule( callback as AnyFunction, options );
			}
		} );
		window.cancelIdleCallback = new Proxy( realCancel, {
			apply: ( target, thisArg, args: unknown[] ) => {
				const [ handle ] = args;
				if ( typeof handle !== "number" ) return Reflect.apply( target, thisArg, args );
				cancel( keyOf( handle ) );
				const realHandle = realHandles.get( handle ) ?? handle;
				realHandles.delete( handle );
				return Reflect.apply( target, thisArg, [ realHandle ] );
			}
		} );
	};

	const heldObservations = new WeakMap<object, HeldObserver>();

	const takeHeldRecords = ( observer: object ) => {
		const held = heldObservations.get( observer );
		heldObservations.delete( observer );
		cancel( observer );
		return held;
	};

	const recordsOf = ( held: HeldObserver | undefined ) =>
		held
			? [
				...held.records,
				...held.deliveries.flatMap( ( [ list ] ) =>
					list instanceof PerformanceObserverEntryList ? list.getEntries() : []
				)
			]
			: [];

	const holdObserver = ( name: string ) => {
		const keepsLatestPerTarget = name === "ResizeObserver";
		const deliversLists = name === "PerformanceObserver";

		const hold = ( callback: AnyFunction, args: unknown[] ) => {
			const [ records, owner ] = args;
			if ( !isObject( owner ) ) return;
			const held = heldObservations.get( owner ) ?? { records: [], deliveries: [] };
			heldObservations.set( owner, held );
			if ( deliversLists ) held.deliveries.push( args );
			else if ( Array.isArray( records ) ) {
				const kept = keepsLatestPerTarget
					? held.records.filter( ( record ) =>
						!records.some( ( next: { target?: unknown } ) =>
							next.target === ( record as { target?: unknown } ).target
						)
					)
					: held.records;
				held.records = [ ...kept, ...records ];
			}
			defer( () => {
				const taken = takeHeldRecords( owner );
				if ( !taken ) return;
				if ( deliversLists ) {
					taken.deliveries.forEach( ( delivery ) =>
						Reflect.apply( callback, owner, delivery )
					);
				} else if ( taken.records.length > 0 ) {
					Reflect.apply( callback, owner, [ taken.records, owner ] );
				}
			}, owner );
		};

		const prototype = proxyConstructor( name, ( target, args, newTarget ) => {
			const [ callback, ...rest ] = args;
			if ( typeof callback !== "function" || isUnwrapped() ) {
				return Reflect.construct( target, args, newTarget );
			}
			return Reflect.construct( target, [
				( ...callbackArgs: unknown[] ) => {
					if ( isFrozen() ) hold( callback as AnyFunction, callbackArgs );
					else return Reflect.apply( callback, callbackArgs[1], callbackArgs );
				},
				...rest
			], newTarget );
		} );
		replace( prototype, "takeRecords", ( target, observer, args ) => {
			const held = isObject( observer ) ? takeHeldRecords( observer ) : undefined;
			const native: unknown = Reflect.apply( target, observer, args );
			return [ ...recordsOf( held ), ...( Array.isArray( native ) ? native : [] ) ];
		} );
		replace( prototype, "disconnect", ( target, observer, args ) => {
			if ( isObject( observer ) ) takeHeldRecords( observer );
			return Reflect.apply( target, observer, args );
		} );
	};

	const audioContexts = new Set<WeakRef<AudioContext>>();
	const suspendedContexts = new Set<AudioContext>();

	const suspendContext = ( context: AudioContext ) => {
		suspendedContexts.add( context );
		void context.suspend().catch( () => {} );
	};

	const watchAudioContexts = () =>
		replaceConstructor( "AudioContext", ( context ) => {
			if ( !( context instanceof AudioContext ) ) return;
			audioContexts.add( new WeakRef( context ) );
			if ( isFrozen() && context.state === "running" ) suspendContext( context );
		} );

	const suspendAudio = () => {
		for ( const reference of audioContexts ) {
			const context = reference.deref();
			if ( !context || context.state === "closed" ) audioContexts.delete( reference );
			else if ( context.state === "running" ) suspendContext( context );
		}
	};

	const resumeAudio = () => {
		suspendedContexts.forEach( ( context ) => void context.resume().catch( () => {} ) );
		suspendedContexts.clear();
	};

	gateEventTargets();
	holdPortMessages();
	holdPromiseSources();
	holdPostedTasks();
	holdIdleCallbacks();
	observerNames.forEach( holdObserver );
	watchAudioContexts();

	return {
		freeze: suspendAudio,
		thaw: () => {
			resumeAudio();
			thawGate?.open();
			thawGate = null;
		}
	};
};
