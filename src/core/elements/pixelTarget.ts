import type { PixelEdgesNear, PixelSegment } from "../color/patchEdges";
import type { Point } from "../overlay/geometry";
import type { DistanceTarget } from "./distances";

const nearestSegment = ( segments: PixelSegment[], position: number, distance: number ) =>
	segments.reduce<PixelSegment | null>( ( best, segment ) => {
		const away = Math.abs( segment.position - position );
		if ( away > distance ) return best;
		return !best || away < Math.abs( best.position - position ) ? segment : best;
	}, null );

const spanAround = ( { start, end }: PixelSegment, along: number ) => {
	const middle = Math.min( Math.max( along, start ), end );
	const reach = Math.min( middle - start, end - middle );
	return { start: middle - reach, length: reach * 2 };
};

const pointTarget = ( { x, y }: Point ): DistanceTarget => ( {
	rect: { left: x, top: y, width: 0, height: 0 },
	quad: null
} );

export const pixelTargetAt = (
	edges: PixelEdgesNear,
	point: Point,
	distance: number
): DistanceTarget | null => {
	const vertical = nearestSegment( edges.vertical, point.x, distance );
	const horizontal = nearestSegment( edges.horizontal, point.y, distance );
	if ( vertical && horizontal ) {
		return pointTarget( { x: vertical.position, y: horizontal.position } );
	}
	if ( vertical ) {
		const { start, length } = spanAround( vertical, point.y );
		return {
			rect: { left: vertical.position, top: start, width: 0, height: length },
			quad: null,
			line: "vertical"
		};
	}
	if ( horizontal ) {
		const { start, length } = spanAround( horizontal, point.x );
		return {
			rect: { left: start, top: horizontal.position, width: length, height: 0 },
			quad: null,
			line: "horizontal"
		};
	}
	return edges.contour ? pointTarget( edges.contour ) : null;
};
