import { frameMs } from "../shared/motion/motion";
import type { GsapTweenInfo, TimeScaleCommand } from "../shared/motion/timeScaleProtocol";
import { gsapListEventName, gsapQueryEventName, gsapTargetEventName, maxListedTweens, maxTweenProperties, maxTweenTargets, timeScaleEventName } from "../shared/motion/timeScaleProtocol";
import { createPauseHolds } from "./pauseHolds";

type GsapTween = {
	vars: Record<string, unknown>;
	duration: () => number;
	totalDuration: () => number;
	repeat: () => number;
	repeatDelay: () => number;
	delay: () => number;
	totalTime: { (): number; ( seconds: number ): unknown };
	paused: { (): boolean; ( paused: boolean ): unknown };
	targets: () => unknown[];
};

type GsapTimeline = {
	timeScale: ( rate: number ) => void;
	paused: ( paused: boolean ) => void;
	time: { (): number; ( seconds: number ): unknown };
	getChildren?: ( nested: boolean, tweens: boolean, timelines: boolean ) => GsapTween[];
};

type PatchedWindow = Window & { gsap?: { globalTimeline: GsapTimeline } };

type TimerCallback = ( ...args: unknown[] ) => void;

const installedKey = Symbol.for( "styleTools.timeScale" );
const hostTagName = "style-tools";
const gatedWindowEvents = [
	"pointerdown",
	"pointerup",
	"pointermove",
	"pointerover",
	"pointerout",
	"pointerenter",
	"pointerleave",
	"pointercancel",
	"mousedown",
	"mouseup",
	"mousemove",
	"mouseover",
	"mouseout",
	"mouseenter",
	"mouseleave",
	"click",
	"dblclick",
	"auxclick",
	"contextmenu",
	"wheel",
	"touchstart",
	"touchmove",
	"touchend",
	"touchcancel",
	"dragstart",
	"dragover",
	"drop",
	"focus",
	"blur",
	"focusin",
	"focusout"
];
const gatedDocumentEvents = [ "keydown", "keyup", "keypress", "visibilitychange" ];
const preventedEvents = [ "click", "auxclick", "dblclick", "contextmenu", "dragstart" ];
const firstOwnHandle = 1_000_000_000;
const gsapTimingKeys = new Set( [
	"duration",
	"delay",
	"ease",
	"repeat",
	"repeatDelay",
	"repeatRefresh",
	"yoyo",
	"yoyoEase",
	"stagger",
	"paused",
	"reversed",
	"immediateRender",
	"overwrite",
	"lazy",
	"inherit",
	"id",
	"data",
	"defaults",
	"keyframes",
	"startAt",
	"runBackwards",
	"callbackScope",
	"scrollTrigger",
	"autoRound",
	"onComplete",
	"onCompleteParams",
	"onStart",
	"onStartParams",
	"onUpdate",
	"onUpdateParams",
	"onRepeat",
	"onRepeatParams",
	"onReverseComplete",
	"onReverseCompleteParams",
	"onInterrupt",
	"onInterruptParams"
] );
const patchedWindow: PatchedWindow = window;

const installTimeScale = () => {
	const real = {
		requestAnimationFrame: window.requestAnimationFrame,
		cancelAnimationFrame: window.cancelAnimationFrame,
		performanceNow: performance.now,
		dateNow: Date.now,
		setTimeout: window.setTimeout,
		setInterval: window.setInterval,
		clearTimeout: window.clearTimeout,
		clearInterval: window.clearInterval
	};
	const realNow = () => Reflect.apply( real.performanceNow, performance, [] );
	const requestRealFrame = ( callback: FrameRequestCallback ): number =>
		Reflect.apply( real.requestAnimationFrame, window, [ callback ] );
	const cancelRealFrame = ( handle: number ) =>
		Reflect.apply( real.cancelAnimationFrame, window, [ handle ] );
	const epochOffset = Reflect.apply( real.dateNow, Date, [] ) - realNow();
	const heldFrames = new Map<number, FrameRequestCallback>();
	const realHandles = new Map<number, number>();
	let rate = 1;
	let realAnchor = realNow();
	let virtualAnchor = realAnchor;
	let nextHandle = firstOwnHandle;
	let scalesDates = false;
	let frozen = false;
	const heldTasks = new Map<unknown, () => void>();
	const releasingTasks = new Map<unknown, () => void>();
	let timersUnwrapped = false;
	let lastFrameTime = -Infinity;
	let stepFramePending = false;
	let pendingGsapSeek = 0;

	const effectiveRate = () => ( frozen ? 0 : rate );
	const isPassThrough = () => effectiveRate() === 1 && virtualAnchor === realAnchor;
	const virtualTimeAt = ( realTime: number ) =>
		virtualAnchor + ( realTime - realAnchor ) * effectiveRate();

	const reanchor = () => {
		const now = realNow();
		virtualAnchor = virtualTimeAt( now );
		realAnchor = now;
	};

	const runFrame = ( callback: FrameRequestCallback, time: number ) => {
		lastFrameTime = time;
		try {
			callback( time );
		} catch ( error ) {
			reportError( error );
		}
	};

	const frameTimeAt = ( realTime: number ) =>
		isPassThrough() ? realTime : Math.max( virtualTimeAt( realTime ), lastFrameTime );

	const deliverFrame = ( handle: number, callback: FrameRequestCallback, realTime: number ) => {
		if ( effectiveRate() === 0 ) heldFrames.set( handle, callback );
		else runFrame( callback, frameTimeAt( realTime ) );
	};

	const scheduleFrame = ( handle: number, callback: FrameRequestCallback ) => {
		realHandles.set(
			handle,
			requestRealFrame( ( realTime ) => {
				realHandles.delete( handle );
				deliverFrame( handle, callback, realTime );
			} )
		);
	};

	const requestTrackedFrame = ( callback: FrameRequestCallback ) => {
		const handle = requestRealFrame( ( realTime ) =>
			deliverFrame( handle, callback, realTime )
		);
		return handle;
	};

	const scaledRequestFrame = ( callback: FrameRequestCallback ) => {
		if ( isPassThrough() ) {
			return timersUnwrapped ? requestRealFrame( callback ) : requestTrackedFrame( callback );
		}
		const handle = nextHandle++;
		if ( effectiveRate() === 0 ) heldFrames.set( handle, callback );
		else scheduleFrame( handle, callback );
		return handle;
	};

	const scaledCancelFrame = ( handle: number ) => {
		heldFrames.delete( handle );
		cancelRealFrame( realHandles.get( handle ) ?? handle );
		realHandles.delete( handle );
	};

	const wrap = <Target extends ( ...args: never[] ) => unknown>(
		target: Target,
		scaled: Target
	) => new Proxy( target, {
		apply: ( _target, _thisArg, args: Parameters<Target> ) => scaled( ...args )
	} );

	const wrapLoose = <Target extends object>(
		target: Target,
		scaled: ( ...args: unknown[] ) => unknown
	) => new Proxy( target, {
		apply: ( _target, _thisArg, args: unknown[] ) => scaled( ...args )
	} );

	const runTimer = ( callback: TimerCallback, args: unknown[] ) => () =>
		Reflect.apply( callback, window, args );

	const defer = ( run: () => void, key: unknown = Symbol() ) => {
		heldTasks.delete( key );
		heldTasks.set( key, run );
	};

	const cancelHeld = ( key: unknown ) => {
		heldTasks.delete( key );
		releasingTasks.delete( key );
	};

	const releaseHeldTasks = () => {
		for ( const [ key, run ] of heldTasks ) {
			releasingTasks.set( key, run );
			Reflect.apply( real.setTimeout, window, [ () => {
				if ( releasingTasks.get( key ) !== run ) return;
				releasingTasks.delete( key );
				run();
			}, 0 ] );
		}
		heldTasks.clear();
	};

	const holdWhileFrozen = ( handle: number, run: () => void ) => {
		if ( frozen ) defer( run, handle );
		else run();
	};

	const scheduleTimer =
		( schedule: typeof window.setTimeout ) =>
		( callback: unknown, delay?: unknown, ...args: unknown[] ): number => {
			if ( typeof callback !== "function" || ( timersUnwrapped && !frozen ) ) {
				return Reflect.apply( schedule, window, [ callback, delay, ...args ] );
			}
			const run = runTimer( callback as TimerCallback, args );
			const handle: number = Reflect.apply( schedule, window, [
				() => holdWhileFrozen( handle, run ),
				delay
			] );
			return handle;
		};

	const clearTimer = ( clear: typeof window.clearTimeout ) => ( handle: unknown ) => {
		if ( typeof handle === "number" ) cancelHeld( handle );
		Reflect.apply( clear, window, [ handle ] );
	};

	window.setTimeout = wrapLoose( real.setTimeout, scheduleTimer( real.setTimeout ) );
	window.setInterval = wrapLoose( real.setInterval, scheduleTimer( real.setInterval ) );
	window.clearTimeout = wrapLoose( real.clearTimeout, clearTimer( real.clearTimeout ) );
	window.clearInterval = wrapLoose( real.clearInterval, clearTimer( real.clearInterval ) );

	const comesFromStyleTools = ( event: Event ) =>
		event.composedPath().some( ( node ) =>
			node instanceof Element && node.localName === hostTagName
		);

	const gate = ( event: Event ) => {
		if ( !frozen || !event.isTrusted || comesFromStyleTools( event ) ) return;
		if ( preventedEvents.includes( event.type ) ) event.preventDefault();
		event.stopImmediatePropagation();
	};

	gatedWindowEvents.forEach( ( type ) =>
		window.addEventListener( type, gate, { capture: true } )
	);
	gatedDocumentEvents.forEach( ( type ) =>
		document.addEventListener( type, gate, { capture: true } )
	);

	window.requestAnimationFrame = wrap( real.requestAnimationFrame, scaledRequestFrame );
	window.cancelAnimationFrame = wrap( real.cancelAnimationFrame, scaledCancelFrame );
	performance.now = wrap(
		real.performanceNow,
		() => ( isPassThrough() ? realNow() : virtualTimeAt( realNow() ) )
	);
	Date.now = wrap(
		real.dateNow,
		() => ( scalesDates && !isPassThrough()
			? Math.round( epochOffset + virtualTimeAt( realNow() ) )
			: Reflect.apply( real.dateNow, Date, [] ) )
	);

	const releaseHeldFrames = () => {
		const frames = [ ...heldFrames ];
		heldFrames.clear();
		for ( const [ handle, callback ] of frames ) scheduleFrame( handle, callback );
	};

	const takeHeldFrames = () => {
		const frames = [ ...heldFrames.values() ];
		heldFrames.clear();
		return frames;
	};

	const runHeldFrames = ( time: number ) => {
		for ( const callback of takeHeldFrames() ) runFrame( callback, time );
	};

	const runHeldFramesAt = ( target: number ) => {
		if ( target <= lastFrameTime ) {
			virtualAnchor = target - frameMs;
			runHeldFrames( virtualAnchor );
			virtualAnchor = target;
		}
		runHeldFrames( target );
	};

	const gsapTimeline = () => patchedWindow.gsap?.globalTimeline;

	const scaleGsap = () => {
		const timeline = gsapTimeline();
		if ( !timeline ) return;
		timeline.paused( effectiveRate() === 0 );
		timeline.timeScale( scalesDates || effectiveRate() === 0 ? 1 : effectiveRate() );
	};

	const seekGsap = ( milliseconds: number ) => {
		const timeline = gsapTimeline();
		if ( !timeline || ( scalesDates && effectiveRate() !== 0 ) ) return;
		timeline.time( Math.max( timeline.time() + milliseconds / 1000, 0 ) );
	};

	const tweenIds = new WeakMap<GsapTween, number>();
	const listedTweens = new Map<number, GsapTween>();
	const seekedTweens = new Map<number, { tween: GsapTween; wasPaused: boolean }>();
	let nextTweenId = 1;

	const finiteOr = ( value: number, fallback: number ) =>
		Number.isFinite( value ) ? value : fallback;

	const tweenIdOf = ( tween: GsapTween ) => {
		const known = tweenIds.get( tween );
		if ( known !== undefined ) return known;
		tweenIds.set( tween, nextTweenId );
		return nextTweenId++;
	};

	const announceTargets = ( tween: GsapTween, id: number ) => {
		for ( const target of tween.targets().slice( 0, maxTweenTargets ) ) {
			if ( !( target instanceof Element ) ) continue;
			target.dispatchEvent(
				new CustomEvent( gsapTargetEventName, { composed: true, detail: String( id ) } )
			);
		}
	};

	const describeTween = ( tween: GsapTween ): GsapTweenInfo => {
		const id = tweenIdOf( tween );
		listedTweens.set( id, tween );
		announceTargets( tween, id );
		return {
			id,
			duration: finiteOr( tween.duration(), 0 ),
			totalDuration: finiteOr( tween.totalDuration(), 0 ),
			repeat: finiteOr( tween.repeat(), 0 ),
			repeatDelay: finiteOr( tween.repeatDelay(), 0 ),
			delay: finiteOr( tween.delay(), 0 ),
			totalTime: finiteOr( tween.totalTime(), 0 ),
			ease: typeof tween.vars.ease === "string" ? tween.vars.ease : "",
			properties: Object
				.keys( tween.vars )
				.filter( ( key ) => !gsapTimingKeys.has( key ) )
				.slice( 0, maxTweenProperties )
		};
	};

	const listGsapTweens = () => {
		listedTweens.clear();
		let list: GsapTweenInfo[] = [];
		try {
			const tweens = gsapTimeline()?.getChildren?.( true, true, false ) ?? [];
			list = tweens.slice( 0, maxListedTweens ).map( describeTween );
		} catch {
			list = [];
		}
		document.dispatchEvent(
			new CustomEvent( gsapListEventName, { detail: JSON.stringify( list ) } )
		);
	};

	const seekTween = ( id: number, seconds: number ) => {
		const tween = seekedTweens.get( id )?.tween ?? listedTweens.get( id );
		if ( !tween ) return;
		if ( !seekedTweens.has( id ) ) seekedTweens.set( id, { tween, wasPaused: tween.paused() } );
		tween.paused( true );
		tween.totalTime( Math.max( seconds, 0 ) );
	};

	const releaseTween = ( id: number ) => {
		const seeked = seekedTweens.get( id );
		seekedTweens.delete( id );
		seeked?.tween.paused( seeked.wasPaused );
	};

	const releaseAllTweens = () => [ ...seekedTweens.keys() ].forEach( releaseTween );

	const runStepFrame = () => {
		stepFramePending = false;
		seekGsap( pendingGsapSeek );
		pendingGsapSeek = 0;
		if ( effectiveRate() === 0 ) runHeldFramesAt( virtualAnchor );
		else lastFrameTime = Math.min( lastFrameTime, virtualTimeAt( realNow() ) );
	};

	const pauseHolds = createPauseHolds( {
		isFrozen: () => frozen,
		isUnwrapped: () => timersUnwrapped && !frozen,
		defer,
		cancel: cancelHeld
	} );

	const setFrozen = ( next: boolean ) => {
		if ( next === frozen ) return;
		reanchor();
		frozen = next;
		scaleGsap();
		if ( frozen ) {
			pauseHolds.freeze();
			return;
		}
		if ( effectiveRate() !== 0 ) releaseHeldFrames();
		releaseHeldTasks();
		pauseHolds.thaw();
	};

	const setRate = ( nextRate: number ) => {
		reanchor();
		rate = nextRate;
		scaleGsap();
		if ( effectiveRate() !== 0 ) releaseHeldFrames();
	};

	const step = ( milliseconds: number ) => {
		virtualAnchor += milliseconds;
		pendingGsapSeek += milliseconds;
		if ( stepFramePending ) return;
		stepFramePending = true;
		requestRealFrame( runStepFrame );
	};

	const restore = () => {
		rate = 1;
		scalesDates = false;
		realAnchor = realNow();
		virtualAnchor = realAnchor;
		lastFrameTime = -Infinity;
		pendingGsapSeek = 0;
		releaseAllTweens();
		scaleGsap();
		releaseHeldFrames();
	};

	const run = ( command: TimeScaleCommand ) => {
		if ( command.kind === "rate" ) setRate( command.rate );
		if ( command.kind === "step" ) step( command.milliseconds );
		if ( command.kind === "restore" ) restore();
		if ( command.kind === "freeze" ) setFrozen( command.frozen );
		if ( command.kind === "unwrapTimers" ) timersUnwrapped = command.enabled;
		if ( command.kind === "gsapSeek" ) seekTween( command.id, command.seconds );
		if ( command.kind === "gsapRelease" ) releaseTween( command.id );
		if ( command.kind === "scaleDates" ) {
			scalesDates = command.enabled;
			scaleGsap();
		}
	};

	document.addEventListener( timeScaleEventName, ( event ) => {
		if ( event instanceof CustomEvent && typeof event.detail === "string" ) {
			run( JSON.parse( event.detail ) );
		}
	} );
	document.addEventListener( gsapQueryEventName, listGsapTweens );
};

if ( !Reflect.get( window, installedKey ) ) {
	Reflect.set( window, installedKey, true );
	installTimeScale();
}
