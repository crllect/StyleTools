import type { MotionRow } from "../../../../shared/motion/motion";

type RowTiming = Pick<MotionRow, "delay" | "duration" | "iterations" | "currentTime">;

export type BarSpan = { start: number; length: number };

export type PlayheadPlace = { kind: "beforeBar"; at: number } | { kind: "inBar"; progress: number };

export const shortestWindowMs = 1000;
export const barMinimum = "var(--timeline-bar-min)";

const clamp = ( value: number, low: number, high: number ) =>
	Math.min( Math.max( value, low ), high );

export const hasKnownLength = ( row: RowTiming ) => row.duration > 0;

export const spanOf = ( row: RowTiming ) =>
	row.iterations === null ? row.duration : row.duration * row.iterations;

const knownEndOf = ( row: RowTiming ) => row.delay + spanOf( row );

const openEndOf = ( row: RowTiming ) => Math.max( row.delay, row.currentTime );

export const rowWindowOf = ( row: RowTiming ) =>
	hasKnownLength( row ) ? knownEndOf( row ) : Math.max( shortestWindowMs, openEndOf( row ) );

export const barSpanOf = ( row: RowTiming, windowMs: number ): BarSpan => ( {
	start: row.delay,
	length: hasKnownLength( row ) ? spanOf( row ) : Math.max( windowMs - row.delay, 0 )
} );

export const playheadTimeOf = ( row: RowTiming ) =>
	row.iterations === null && row.duration > 0 && row.currentTime > row.delay
		? row.delay + ( ( row.currentTime - row.delay ) % row.duration )
		: row.currentTime;

export const playheadPlaceOf = (
	row: RowTiming,
	windowMs: number,
	heldProgress: number | null
): PlayheadPlace => {
	if ( heldProgress !== null ) return { kind: "inBar", progress: clamp( heldProgress, 0, 1 ) };
	const time = playheadTimeOf( row );
	if ( time < row.delay ) return { kind: "beforeBar", at: windowMs > 0 ? time / windowMs : 0 };
	const { length } = barSpanOf( row, windowMs );
	return {
		kind: "inBar",
		progress: length > 0 ? clamp( ( time - row.delay ) / length, 0, 1 ) : 0
	};
};

export const iterationShare = ( row: RowTiming ) =>
	hasKnownLength( row ) && row.iterations !== null && row.iterations > 1 ? 1 / row.iterations : 1;

const roundedPercent = ( fraction: number ) => `${Math.round( fraction * 1e6 ) / 1e4}%`;

export const barLeftCss = ( span: BarSpan, windowMs: number ) =>
	`min(${roundedPercent( span.start / windowMs )}, 100% - ${barMinimum})`;

export const barWidthCss = ( span: BarSpan, windowMs: number ) =>
	`max(${roundedPercent( span.length / windowMs )}, ${barMinimum})`;

export const playheadLeftCss = ( place: PlayheadPlace, span: BarSpan, windowMs: number ) =>
	place.kind === "beforeBar"
		? roundedPercent( clamp( place.at, 0, 1 ) )
		: `clamp(0%, ${barLeftCss( span, windowMs )} + ${
			barWidthCss( span, windowMs )
		} * ${place.progress}, 100%)`;

export const progressAtPointer = ( clientX: number, bar: { left: number; width: number } ) =>
	bar.width > 0 ? clamp( ( clientX - bar.left ) / bar.width, 0, 1 ) : 0;
