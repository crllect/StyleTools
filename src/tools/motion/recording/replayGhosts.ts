import type { GhostSpan } from "./recordingData";
import { isKeyframeEffect } from "./recordingData";

type Ghost = { span: GhostSpan; animation: Animation };

const replayableKeyframes = ( effect: KeyframeEffect ): Keyframe[] =>
	effect.getKeyframes().map( ( { computedOffset: _computedOffset, ...keyframe } ) => keyframe );

type TimeSpan = { from: number; to: number };

export const startLeadMs = 50;

const covers = ( span: TimeSpan, position: number ) => span.from <= position && position <= span.to;

const startsSoonAfter = ( span: TimeSpan, position: number ) =>
	position < span.from && span.from - position <= startLeadMs;

export const coveringSpan = <Spanned extends TimeSpan>( spans: Spanned[], position: number ) =>
	spans.findLast( ( span ) => covers( span, position ) ) ?? null;

export const shownSpan = <Spanned extends TimeSpan>( spans: Spanned[], position: number ) =>
	coveringSpan( spans, position )
		?? spans.find( ( span ) => startsSoonAfter( span, position ) )
		?? null;

export const createGhostSpans = () => {
	let spans = new Map<string, GhostSpan[]>();
	let spanOf = new WeakMap<Animation, GhostSpan>();

	const note = ( key: string, animation: Animation, time: number ) => {
		const known = spanOf.get( animation );
		if ( known ) {
			known.to = time;
			return;
		}
		const effect = animation.effect;
		if ( !isKeyframeEffect( effect ) || !effect.target ) return;
		const span: GhostSpan = {
			from: time,
			to: time,
			animation,
			target: effect.target,
			pseudoElement: effect.pseudoElement,
			keyframes: replayableKeyframes( effect ),
			timing: effect.getTiming()
		};
		spanOf.set( animation, span );
		spans.set( key, [ ...spans.get( key ) ?? [], span ] );
	};

	return {
		note,
		spans: (): ReadonlyMap<string, GhostSpan[]> => spans,
		clear: () => {
			spans = new Map();
			spanOf = new WeakMap();
		}
	};
};

export const createReplayGhosts = ( spans: ReadonlyMap<string, GhostSpan[]> ) => {
	const ghosts = new Map<string, Ghost>();
	const ghostAnimations = new WeakSet<Animation>();

	const spanAt = ( key: string, position: number ) =>
		shownSpan( spans.get( key ) ?? [], position );

	const isRecordedAt = ( key: string, animation: Animation, position: number ) =>
		coveringSpan( spans.get( key ) ?? [], position )?.animation === animation;

	const ghostFor = ( key: string, span: GhostSpan ) => {
		const known = ghosts.get( key );
		if ( known?.span === span ) return known.animation;
		known?.animation.cancel();
		const animation = span.target.animate( span.keyframes, {
			...span.timing,
			fill: "both",
			pseudoElement: span.pseudoElement
		} );
		animation.pause();
		ghostAnimations.add( animation );
		ghosts.set( key, { span, animation } );
		return animation;
	};

	const removeGhost = ( key: string ) => {
		ghosts.get( key )?.animation.cancel();
		ghosts.delete( key );
	};

	const show = (
		position: number,
		liveKeys: Set<string>,
		timeOf: ( key: string ) => number | null
	) => {
		for ( const key of spans.keys() ) {
			const span = liveKeys.has( key ) ? null : spanAt( key, position );
			const time = !span?.target.isConnected
				? null
				: position < span.from
				? 0
				: timeOf( key );
			if ( !span || time === null ) {
				removeGhost( key );
				continue;
			}
			ghostFor( key, span ).currentTime = time;
		}
	};

	return {
		show,
		isRecordedAt,
		isGhost: ( animation: Animation ) => ghostAnimations.has( animation ),
		removeAll: () => [ ...ghosts.keys() ].forEach( removeGhost )
	};
};
