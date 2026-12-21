import type { GsapTweenInfo } from "../../shared/motion/timeScaleProtocol";
import { dispatchTimeScaleCommand, gsapListEventName, gsapQueryEventName, gsapTargetEventName, maxTweenTargets, parseGsapTweens } from "../../shared/motion/timeScaleProtocol";

export type GsapTween = GsapTweenInfo & { targets: Element[] };

const cycleOf = ( tween: GsapTweenInfo ) => tween.duration + tween.repeatDelay;

export const repeatsForever = ( tween: GsapTweenInfo ) => tween.repeat < 0;

export const gsapIterations = ( tween: GsapTweenInfo ) =>
	repeatsForever( tween ) ? null : tween.repeat + 1;

export const gsapSpanSeconds = ( tween: GsapTweenInfo ) =>
	repeatsForever( tween ) ? tween.duration : tween.totalDuration;

export const gsapProgress = ( tween: GsapTweenInfo ) => {
	const span = gsapSpanSeconds( tween );
	if ( span <= 0 ) return 0;
	const time = repeatsForever( tween ) && cycleOf( tween ) > 0
		? tween.totalTime % cycleOf( tween )
		: tween.totalTime;
	return Math.min( Math.max( time / span, 0 ), 1 );
};

export const gsapSeekSeconds = ( tween: GsapTweenInfo, progress: number ) => {
	if ( !repeatsForever( tween ) ) return progress * tween.totalDuration;
	const cycle = cycleOf( tween );
	const iterationStart = cycle > 0 ? Math.floor( tween.totalTime / cycle ) * cycle : 0;
	return iterationStart + progress * tween.duration;
};

export const readGsapTweens = (): GsapTween[] => {
	const targets = new Map<number, Element[]>();
	let listed: GsapTweenInfo[] = [];
	const onTarget = ( event: Event ) => {
		const id = event instanceof CustomEvent ? Number( event.detail ) : Number.NaN;
		const target = event.composedPath()[0];
		if ( !Number.isFinite( id ) || !( target instanceof Element ) ) return;
		const found = targets.get( id ) ?? [];
		if ( found.length < maxTweenTargets && !found.includes( target ) ) found.push( target );
		targets.set( id, found );
	};
	const onList = ( event: Event ) => {
		if ( event instanceof CustomEvent && typeof event.detail === "string" ) {
			listed = parseGsapTweens( event.detail );
		}
	};
	window.addEventListener( gsapTargetEventName, onTarget, { capture: true } );
	document.addEventListener( gsapListEventName, onList );
	document.dispatchEvent( new CustomEvent( gsapQueryEventName ) );
	window.removeEventListener( gsapTargetEventName, onTarget, { capture: true } );
	document.removeEventListener( gsapListEventName, onList );
	return listed.map( ( tween ) => ( { ...tween, targets: targets.get( tween.id ) ?? [] } ) );
};

export const seekGsapTween = ( tween: GsapTweenInfo, progress: number ) =>
	dispatchTimeScaleCommand( {
		kind: "gsapSeek",
		id: tween.id,
		seconds: gsapSeekSeconds( tween, progress )
	} );

export const releaseGsapTween = ( id: number ) =>
	dispatchTimeScaleCommand( { kind: "gsapRelease", id } );
