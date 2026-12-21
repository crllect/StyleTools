import type { Point } from "../../core/overlay/geometry";
import { distanceBetween, rectBetween } from "../../core/overlay/geometry";
import type { Measurement } from "./measurement";
import type { ShapeProbes } from "./snapping";

type Corner = "start" | "end";

export type Handle = { point: Point; xFrom: Corner; yFrom: Corner };

export type Hit = { kind: "handle"; index: number; handle: Handle } | {
	kind: "body";
	index: number;
};

const handleReach = 7;
const lineReach = 5;

export const handlesOf = ( { shape, start, end }: Measurement ): Handle[] => {
	const atStart: Handle = { point: start, xFrom: "start", yFrom: "start" };
	const atEnd: Handle = { point: end, xFrom: "end", yFrom: "end" };
	if ( shape === "circle" ) return [ atEnd ];
	if ( shape === "line" ) return [ atStart, atEnd ];
	return [
		atStart,
		atEnd,
		{ point: { x: end.x, y: start.y }, xFrom: "end", yFrom: "start" },
		{ point: { x: start.x, y: end.y }, xFrom: "start", yFrom: "end" }
	];
};

const distanceToSegment = ( point: Point, from: Point, to: Point ) => {
	const length = distanceBetween( from, to );
	if ( length === 0 ) return distanceBetween( point, from );
	const along =
		( ( point.x - from.x ) * ( to.x - from.x ) + ( point.y - from.y ) * ( to.y - from.y ) )
		/ length ** 2;
	const clamped = Math.min( Math.max( along, 0 ), 1 );
	return distanceBetween( point, {
		x: from.x + clamped * ( to.x - from.x ),
		y: from.y + clamped * ( to.y - from.y )
	} );
};

const touchesBody = ( { shape, start, end }: Measurement, point: Point ) => {
	if ( shape === "line" ) return distanceToSegment( point, start, end ) <= lineReach;
	if ( shape === "circle" ) {
		return distanceBetween( point, start ) <= distanceBetween( start, end );
	}
	const rect = rectBetween( start, end );
	return point.x >= rect.left
		&& point.x <= rect.left + rect.width
		&& point.y >= rect.top
		&& point.y <= rect.top + rect.height;
};

const hitOn = ( measurements: Measurement[], index: number, point: Point ): Hit | null => {
	const measurement = measurements[index];
	if ( !measurement ) return null;
	const handle = handlesOf( measurement ).find( ( candidate ) =>
		distanceBetween( candidate.point, point ) <= handleReach
	);
	if ( handle ) return { kind: "handle", index, handle };
	return touchesBody( measurement, point ) ? { kind: "body", index } : null;
};

export const hitTest = (
	measurements: Measurement[],
	point: Point,
	preferred: number | null = null
): Hit | null => {
	const preferredHit = preferred === null ? null : hitOn( measurements, preferred, point );
	if ( preferredHit ) return preferredHit;
	for ( let index = measurements.length - 1; index >= 0; index-- ) {
		const measurement = measurements[index];
		if ( !measurement ) continue;
		const handle = handlesOf( measurement ).find( ( candidate ) =>
			distanceBetween( candidate.point, point ) <= handleReach
		);
		if ( handle ) return { kind: "handle", index, handle };
	}
	for ( let index = measurements.length - 1; index >= 0; index-- ) {
		const measurement = measurements[index];
		if ( measurement && touchesBody( measurement, point ) ) return { kind: "body", index };
	}
	return null;
};

export const moveHandle = (
	measurement: Measurement,
	handle: Handle,
	point: Point
): Measurement => {
	const moved = { start: { ...measurement.start }, end: { ...measurement.end } };
	moved[handle.xFrom].x = point.x;
	moved[handle.yFrom].y = point.y;
	return { ...measurement, ...moved };
};

export const translate = ( measurement: Measurement, by: Point ): Measurement => ( {
	...measurement,
	start: { x: measurement.start.x + by.x, y: measurement.start.y + by.y },
	end: { x: measurement.end.x + by.x, y: measurement.end.y + by.y }
} );

export const boundsOf = ( { shape, start, end }: Measurement ) => {
	if ( shape !== "circle" ) return rectBetween( start, end );
	const radius = distanceBetween( start, end );
	return { left: start.x - radius, top: start.y - radius, width: radius * 2, height: radius * 2 };
};

export const probesOf = ( measurement: Measurement ): ShapeProbes => {
	const { shape, start, end } = measurement;
	if ( shape === "line" ) {
		const middle = { x: ( start.x + end.x ) / 2, y: ( start.y + end.y ) / 2 };
		return {
			xs: [ start.x, middle.x, end.x ],
			ys: [ start.y, middle.y, end.y ],
			points: [ start, middle, end ],
			centerIndex: 1,
			rowProbes: [],
			columnProbes: []
		};
	}
	const { left, top, width, height } = boundsOf( measurement );
	const [ midX, maxX ] = [ left + width / 2, left + width ];
	const [ midY, maxY ] = [ top + height / 2, top + height ];
	const middles = [ { x: left, y: midY }, { x: maxX, y: midY }, { x: midX, y: top }, {
		x: midX,
		y: maxY
	} ];
	const outline = shape === "circle" ? middles : [
		{ x: left, y: top },
		{ x: maxX, y: top },
		{ x: left, y: maxY },
		{ x: maxX, y: maxY },
		...middles
	];
	return {
		xs: [ left, midX, maxX ],
		ys: [ top, midY, maxY ],
		points: [ ...outline, { x: midX, y: midY } ],
		centerIndex: outline.length,
		rowProbes: shape === "circle" ? [ 0, 1 ] : [],
		columnProbes: shape === "circle" ? [ 2, 3 ] : []
	};
};

export const cursorFor = ( hit: Hit | null, isDragging: boolean ) => {
	if ( !hit ) return "crosshair";
	if ( hit.kind === "body" ) return isDragging ? "grabbing" : "move";
	const { xFrom, yFrom } = hit.handle;
	return xFrom === yFrom ? "nwse-resize" : "nesw-resize";
};
