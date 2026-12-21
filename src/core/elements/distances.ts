import type { Rect } from "../overlay/geometry";
import { drawLabel, overlayColors } from "../overlay/overlayDrawing";
import type { Quad } from "./transforms";
import { traceQuad } from "./transforms";
import { roundTo } from "./units";

type Segment = { fromX: number; fromY: number; toX: number; toY: number };

const right = ( rect: Rect ) => rect.left + rect.width;
const bottom = ( rect: Rect ) => rect.top + rect.height;
const centerX = ( rect: Rect ) => rect.left + rect.width / 2;
const centerY = ( rect: Rect ) => rect.top + rect.height / 2;

const contains = ( outer: Rect, inner: Rect ) =>
	inner.left >= outer.left
	&& inner.top >= outer.top
	&& right( inner ) <= right( outer )
	&& bottom( inner ) <= bottom( outer );

const insideSegments = ( inner: Rect, outer: Rect ): Segment[] => [
	{ fromX: centerX( inner ), fromY: inner.top, toX: centerX( inner ), toY: outer.top },
	{
		fromX: centerX( inner ),
		fromY: bottom( inner ),
		toX: centerX( inner ),
		toY: bottom( outer )
	},
	{ fromX: inner.left, fromY: centerY( inner ), toX: outer.left, toY: centerY( inner ) },
	{ fromX: right( inner ), fromY: centerY( inner ), toX: right( outer ), toY: centerY( inner ) }
];

const overlapMiddle = ( startA: number, endA: number, startB: number, endB: number ) => {
	const start = Math.max( startA, startB );
	const end = Math.min( endA, endB );
	return start <= end ? ( start + end ) / 2 : ( startA + endA ) / 2;
};

const apartSegments = ( from: Rect, to: Rect ): Segment[] => {
	const y = overlapMiddle( from.top, bottom( from ), to.top, bottom( to ) );
	const x = overlapMiddle( from.left, right( from ), to.left, right( to ) );
	return [
		...( to.left >= right( from )
			? [ { fromX: right( from ), fromY: y, toX: to.left, toY: y } ]
			: [] ),
		...( right( to ) <= from.left
			? [ { fromX: from.left, fromY: y, toX: right( to ), toY: y } ]
			: [] ),
		...( to.top >= bottom( from )
			? [ { fromX: x, fromY: bottom( from ), toX: x, toY: to.top } ]
			: [] ),
		...( bottom( to ) <= from.top
			? [ { fromX: x, fromY: from.top, toX: x, toY: bottom( to ) } ]
			: [] )
	];
};

export const distanceSegments = ( from: Rect, to: Rect ) => {
	if ( contains( to, from ) ) return insideSegments( from, to );
	if ( contains( from, to ) ) return insideSegments( to, from );
	return apartSegments( from, to );
};

const pointMarkRadius = 3;

const strokeRect = ( context: CanvasRenderingContext2D, rect: Rect ) => {
	const left = Math.round( rect.left ) + 0.5;
	const top = Math.round( rect.top ) + 0.5;
	const width = Math.max( Math.round( rect.width ) - 1, 0 );
	const height = Math.max( Math.round( rect.height ) - 1, 0 );
	context.beginPath();
	if ( width === 0 && height === 0 ) context.arc( left, top, pointMarkRadius, 0, Math.PI * 2 );
	else if ( width === 0 || height === 0 ) {
		context.moveTo( left, top );
		context.lineTo( left + width, top + height );
	} else context.rect( left, top, width, height );
	context.stroke();
};

export type DistanceTarget = {
	rect: Rect;
	quad: Quad | null;
	line?: "vertical" | "horizontal";
};

const strokeTarget = ( context: CanvasRenderingContext2D, { rect, quad }: DistanceTarget ) => {
	if ( !quad ) {
		strokeRect( context, rect );
		return;
	}
	context.beginPath();
	traceQuad( context, quad );
	context.stroke();
};

export const segmentsTo = ( from: Rect, to: DistanceTarget ): Segment[] => {
	const segments = distanceSegments( from, to.rect );
	if ( to.line === "vertical" ) return segments.filter( ( { fromY, toY } ) => fromY === toY );
	if ( to.line === "horizontal" ) return segments.filter( ( { fromX, toX } ) => fromX === toX );
	return segments;
};

export const drawDistances = (
	context: CanvasRenderingContext2D,
	from: DistanceTarget,
	to: DistanceTarget,
	targetColor: string = overlayColors.distance
) => {
	context.lineWidth = 1;
	context.strokeStyle = overlayColors.distance;
	strokeTarget( context, from );
	context.strokeStyle = targetColor;
	context.setLineDash( [ 4, 3 ] );
	strokeTarget( context, to );
	context.setLineDash( [] );
	context.strokeStyle = overlayColors.distance;
	for ( const { fromX, fromY, toX, toY } of segmentsTo( from.rect, to ) ) {
		const length = Math.hypot( toX - fromX, toY - fromY );
		if ( length < 0.5 ) continue;
		context.beginPath();
		context.moveTo( Math.round( fromX ) + 0.5, Math.round( fromY ) + 0.5 );
		context.lineTo( Math.round( toX ) + 0.5, Math.round( toY ) + 0.5 );
		context.stroke();
		drawLabel(
			context,
			`${roundTo( length, 1 )}`,
			( fromX + toX ) / 2,
			( fromY + toY ) / 2,
			overlayColors.distance
		);
	}
};
