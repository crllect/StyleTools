import type { PixelEdgesNear, PixelSegment } from "../../core/color/pixels";
import { fontSizeOf } from "../../core/elements/units";
import { pageElementAt, pageTargetAt } from "../../core/input/pageInput";
import type { Point, Rect } from "../../core/overlay/geometry";
import type { FrameSnap } from "../../shared/frames/frames";
import type { SnapKind, SnapTarget } from "./boxTargets";
import { targetsOf } from "./boxTargets";
import type { EdgeIndex } from "./edgeIndex";
import { createEdgeIndex } from "./edgeIndex";

export {
	snapKinds
} from "./boxTargets";
export type {
	SnapKind,
	SnapTarget
} from "./boxTargets";

export type SnapGuide = { position: number; kind: SnapKind };

export type ShapeOutline = { kind: "segment"; from: Point; to: Point } | {
	kind: "circle";
	center: Point;
	radius: number;
};

export type ShapeProbes = {
	xs: number[];
	ys: number[];
	points: Point[];
	centerIndex: number;
	rowProbes: number[];
	columnProbes: number[];
};

export type SnapOptions = {
	measurementRects: Rect[];
	shapes: ShapeOutline[];
	pixelEdgesAt: ( points: Point[] ) => PixelEdgesNear[];
	gridSize: number | null;
	center: Point | null;
	extendedTargets: ( probes: ShapeProbes ) => SnapTarget[];
	boxes: boolean;
	from: { edges: boolean; center: boolean };
	frameTargets: SnapTarget[];
};

export type Snap = {
	point: Point;
	marker: Point;
	guideX: SnapGuide | null;
	guideY: SnapGuide | null;
	snappedTo: SnapTarget[];
	onShape: Point | null;
	onShapeKind: SnapKind;
	hovered: Rect | null;
};

type Edge = { position: number; target: SnapTarget };

type Orientation = "vertical" | "horizontal";

type Fit = { edge: Edge; shift: number; index: number; distance: number };

type Offset = readonly [ number, number ];

export const snapDistance = 6;
const ancestorsConsidered = 2;
const gridOffsets: Offset[] = [ -snapDistance, 0, snapDistance ].flatMap( ( x ) =>
	[ -snapDistance, 0, snapDistance ].map( ( y ) => [ x, y ] as const )
);
const crossOffsets: Offset[] = [
	[ 0, 0 ],
	[ -snapDistance, 0 ],
	[ snapDistance, 0 ],
	[ 0, -snapDistance ],
	[ 0, snapDistance ]
];
const frameIndexIdleMs = 5000;

const withAncestors = ( element: Element | null ) => {
	const chain: Element[] = [];
	for (
		let current = element;
		current && chain.length <= ancestorsConsidered;
		current = current.parentElement
	) {
		if ( current !== document.documentElement && current !== document.body ) {
			chain.push( current );
		}
	}
	return chain;
};

const elementTargetsNear = ( host: HTMLElement | null, points: Point[], offsets: Offset[] ) => {
	const elements = new Set(
		points.flatMap( ( { x, y } ) =>
			offsets.flatMap( ( [ offsetX, offsetY ] ) =>
				withAncestors( pageElementAt( host, x + offsetX, y + offsetY ) )
			)
		)
	);
	return [ ...elements ].flatMap( targetsOf );
};

let frameIndex: EdgeIndex | null = null;
let frameIndexTimer: ReturnType<typeof setTimeout> | undefined;

const frameEdgeIndex = () => {
	frameIndex ??= createEdgeIndex( null );
	clearTimeout( frameIndexTimer );
	frameIndexTimer = setTimeout( () => {
		frameIndex?.dispose();
		frameIndex = null;
	}, frameIndexIdleMs );
	return frameIndex;
};

const gridEdges = ( position: number, scroll: number, size: number, kind: "grid" ): Edge[] => {
	const nearest = Math.round( ( position + scroll ) / size ) * size - scroll;
	return [ {
		position: nearest,
		target: { rect: { left: 0, top: 0, width: 0, height: 0 }, kind }
	} ];
};

const centerEdge = ( position: number ): Edge => ( {
	position,
	target: { rect: { left: 0, top: 0, width: 0, height: 0 }, kind: "center" }
} );

const nearestOnShape = ( point: Point, shape: ShapeOutline ): Point => {
	if ( shape.kind === "circle" ) {
		const dx = point.x - shape.center.x;
		const dy = point.y - shape.center.y;
		const length = Math.hypot( dx, dy ) || 1;
		return {
			x: shape.center.x + ( dx / length ) * shape.radius,
			y: shape.center.y + ( dy / length ) * shape.radius
		};
	}
	const { from, to } = shape;
	const lengthSquared = ( to.x - from.x ) ** 2 + ( to.y - from.y ) ** 2;
	const along = lengthSquared === 0 ? 0 : Math.min(
		Math.max(
			( ( point.x - from.x ) * ( to.x - from.x ) + ( point.y - from.y ) * ( to.y - from.y ) )
				/ lengthSquared,
			0
		),
		1
	);
	return { x: from.x + ( to.x - from.x ) * along, y: from.y + ( to.y - from.y ) * along };
};

const nearestShapePoint = ( point: Point, shapes: ShapeOutline[] ) =>
	shapes
		.map( ( shape ) => nearestOnShape( point, shape ) )
		.filter( ( candidate ) =>
			Math.hypot( candidate.x - point.x, candidate.y - point.y ) <= snapDistance
		)
		.sort( ( first, second ) =>
			Math.hypot( first.x - point.x, first.y - point.y )
			- Math.hypot( second.x - point.x, second.y - point.y )
		)[0] ?? null;

const nearestEdge = ( position: number, edges: Edge[] ) =>
	edges.reduce<Edge | null>( ( best, edge ) => {
		const distance = Math.abs( edge.position - position );
		if ( distance > snapDistance ) return best;
		return !best || distance < Math.abs( best.position - position ) ? edge : best;
	}, null );

const verticalEdgesOf = ( target: SnapTarget ): Edge[] => [
	{ position: target.rect.left, target },
	{ position: target.rect.left + target.rect.width, target }
];

const horizontalEdgesOf = ( target: SnapTarget ): Edge[] => [
	{ position: target.rect.top, target },
	{ position: target.rect.top + target.rect.height, target }
];

const verticalPixelEdge = ( { position, start, end }: PixelSegment ): Edge => ( {
	position,
	target: {
		rect: { left: position, top: start, width: 0, height: end - start },
		kind: "pixels"
	}
} );

const horizontalPixelEdge = ( { position, start, end }: PixelSegment ): Edge => ( {
	position,
	target: {
		rect: { left: start, top: position, width: end - start, height: 0 },
		kind: "pixels"
	}
} );

const crossingEdge = ( position: number, along: number, axis: "x" | "y" ): Edge => ( {
	position,
	target: {
		rect: axis === "x"
			? { left: position, top: along, width: 0, height: 0 }
			: { left: along, top: position, width: 0, height: 0 },
		kind: "pixels"
	}
} );

export const frameSnapAt = ( points: Point[], extended: boolean ): FrameSnap => {
	const [ cursor = { x: 0, y: 0 } ] = points;
	const element = pageTargetAt( null, cursor.x, cursor.y );
	const rect = element?.getBoundingClientRect();
	return {
		targets: [
			...elementTargetsNear( null, points, points.length > 1 ? crossOffsets : gridOffsets ),
			...( extended
				? frameEdgeIndex().near(
					points.map( ( { x } ) => x ),
					points.map( ( { y } ) => y ),
					snapDistance
				)
				: [] )
		],
		hit: element && rect
			? {
				rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
				radius: parseFloat( getComputedStyle( element ).borderTopLeftRadius ) || 0,
				emBase: fontSizeOf( element )
			}
			: null,
		scroll: { x: window.scrollX, y: window.scrollY }
	};
};

export const hoveredRect = ( host: HTMLElement, { x, y }: Point ): Rect | null => {
	const element = pageElementAt( host, x, y );
	if ( !element || element === document.documentElement || element === document.body ) {
		return null;
	}
	const { left, top, width, height } = element.getBoundingClientRect();
	return { left, top, width, height };
};

const guideOf = ( edge: Edge | null ): SnapGuide | null =>
	edge ? { position: edge.position, kind: edge.target.kind } : null;

const edgesAround = (
	host: HTMLElement,
	probes: ShapeProbes,
	options: SnapOptions,
	offsets: Offset[]
) => {
	const targets = [
		...( options.boxes ? elementTargetsNear( host, probes.points, offsets ) : [] ),
		...( options.boxes ? options.extendedTargets( probes ) : [] ),
		...options.measurementRects.map( ( rect ): SnapTarget => ( {
			rect,
			kind: "measurement"
		} ) ),
		...options.frameTargets
	];
	const pixelEdges = options.pixelEdgesAt( probes.points );
	const crossings = ( indexes: number[], read: ( edges: PixelEdgesNear ) => number | null ) =>
		indexes.flatMap( ( index ) => {
			const position = pixelEdges[index] ? read( pixelEdges[index] ) : null;
			const point = probes.points[index];
			return position === null || !point ? [] : [ { position, point } ];
		} );
	const grid = options.gridSize && options.gridSize >= 2 ? options.gridSize : null;
	return {
		vertical: [
			...targets.flatMap( verticalEdgesOf ),
			...pixelEdges.flatMap( ( { vertical } ) => vertical.map( verticalPixelEdge ) ),
			...crossings( probes.rowProbes, ( edges ) => edges.rowCrossing ).map(
				( { position, point } ) => crossingEdge( position, point.y, "x" )
			),
			...( grid
				? probes.xs.flatMap( ( x ) => gridEdges( x, window.scrollX, grid, "grid" ) )
				: [] ),
			...( options.center ? [ centerEdge( options.center.x ) ] : [] )
		],
		horizontal: [
			...targets.flatMap( horizontalEdgesOf ),
			...pixelEdges.flatMap( ( { horizontal } ) => horizontal.map( horizontalPixelEdge ) ),
			...crossings( probes.columnProbes, ( edges ) => edges.columnCrossing ).map(
				( { position, point } ) => crossingEdge( position, point.x, "y" )
			),
			...( grid
				? probes.ys.flatMap( ( y ) => gridEdges( y, window.scrollY, grid, "grid" ) )
				: [] ),
			...( options.center ? [ centerEdge( options.center.y ) ] : [] )
		],
		contours: pixelEdges.map( ( { contour } ) => contour )
	};
};

const isRealTarget = ( target: SnapTarget | undefined ): target is SnapTarget =>
	target !== undefined && target.kind !== "grid" && target.kind !== "center";

const snapAt = (
	point: Point,
	marker: Point,
	fitX: Fit | null,
	fitY: Fit | null,
	hovered: Rect | null
): Snap => ( {
	point,
	marker: { x: fitX?.edge.position ?? marker.x, y: fitY?.edge.position ?? marker.y },
	guideX: guideOf( fitX?.edge ?? null ),
	guideY: guideOf( fitY?.edge ?? null ),
	snappedTo: [ ...new Set( [ fitX?.edge.target, fitY?.edge.target ].filter( isRealTarget ) ) ],
	onShape: null,
	onShapeKind: "measurement",
	hovered
} );

const onShapeSnap = (
	point: Point,
	onShape: Point,
	kind: SnapKind,
	hovered: Rect | null
): Snap => ( {
	point,
	marker: onShape,
	guideX: null,
	guideY: null,
	snappedTo: [],
	onShape,
	onShapeKind: kind,
	hovered
} );

const movementThreshold = 0.01;
const centerProbe = 1;
const holdTolerance = 0.1;
const newtonSteps = 3;
const singularLimit = 0.01;

const bestFit = (
	positions: number[],
	nudged: number[],
	edges: Edge[],
	from: SnapOptions["from"]
) => positions.reduce<Fit | null>( ( best, position, index ) => {
	const rate = ( nudged[index] ?? position ) - position;
	const isAllowed = index === centerProbe ? from.center : from.edges;
	const edge = !isAllowed || Math.abs( rate ) < movementThreshold
		? null
		: nearestEdge( position, edges );
	if ( !edge ) return best;
	const distance = Math.abs( edge.position - position );
	return !best || distance < best.distance
		? { edge, shift: ( edge.position - position ) / rate, index, distance }
		: best;
}, null );

type ShapeFit = { shift: Point; onShape: Point; distance: number };

const shapeFit = (
	probes: ShapeProbes,
	nudgedX: ShapeProbes,
	nudgedY: ShapeProbes,
	options: SnapOptions
) => probes.points.reduce<ShapeFit | null>( ( best, point, index ) => {
	const isAllowed = index === probes.centerIndex ? options.from.center : options.from.edges;
	const onShape = isAllowed ? nearestShapePoint( point, options.shapes ) : null;
	const alongX = nudgedX.points[index];
	const alongY = nudgedY.points[index];
	if ( !onShape || !alongX || !alongY ) return best;
	const rateXx = alongX.x - point.x;
	const rateXy = alongX.y - point.y;
	const rateYx = alongY.x - point.x;
	const rateYy = alongY.y - point.y;
	const determinant = rateXx * rateYy - rateYx * rateXy;
	if ( Math.abs( determinant ) < singularLimit ) return best;
	const gapX = onShape.x - point.x;
	const gapY = onShape.y - point.y;
	const distance = Math.hypot( gapX, gapY );
	if ( best && distance >= best.distance ) return best;
	return {
		shift: {
			x: ( rateYy * gapX - rateYx * gapY ) / determinant,
			y: ( rateXx * gapY - rateXy * gapX ) / determinant
		},
		onShape,
		distance
	};
}, null );

const probeAxis = ( probes: ShapeProbes, axis: "x" | "y" ) => axis === "x" ? probes.xs : probes.ys;

const holds = ( probes: ShapeProbes, fit: Fit | null, axis: "x" | "y" ) =>
	fit !== null
	&& probeAxis( probes, axis ).some( ( position ) =>
		Math.abs( position - fit.edge.position ) <= holdTolerance
	);

const refineAlong = (
	start: Point,
	fit: Fit,
	axis: "x" | "y",
	probesAt: ( cursor: Point ) => ShapeProbes
) => {
	let point = start;
	for ( let step = 0; step < newtonSteps; step++ ) {
		const current = probeAxis( probesAt( point ), axis )[fit.index];
		if ( current === undefined ) break;
		const gap = fit.edge.position - current;
		if ( Math.abs( gap ) <= holdTolerance / 10 ) break;
		const nudge = axis === "x"
			? { x: point.x + 1, y: point.y }
			: { x: point.x, y: point.y + 1 };
		const rate = ( probeAxis( probesAt( nudge ), axis )[fit.index] ?? current ) - current;
		if ( Math.abs( rate ) < movementThreshold ) break;
		point = axis === "x"
			? { x: point.x + gap / rate, y: point.y }
			: { x: point.x, y: point.y + gap / rate };
	}
	return point;
};

const settleFits = (
	cursor: Point,
	fitX: Fit | null,
	fitY: Fit | null,
	probesAt: ( cursor: Point ) => ShapeProbes
) => {
	const both = { x: cursor.x + ( fitX?.shift ?? 0 ), y: cursor.y + ( fitY?.shift ?? 0 ) };
	const snapped = probesAt( both );
	const isHeld = ( !fitX || holds( snapped, fitX, "x" ) )
		&& ( !fitY || holds( snapped, fitY, "y" ) );
	if ( isHeld ) return { point: both, probes: snapped, fitX, fitY };
	const useX = fitX !== null && ( fitY === null || fitX.distance <= fitY.distance );
	const primary = useX ? fitX : fitY;
	if ( !primary ) return { point: cursor, probes: probesAt( cursor ), fitX: null, fitY: null };
	const axis = useX ? "x" : "y";
	const shifted = useX
		? { x: cursor.x + primary.shift, y: cursor.y }
		: { x: cursor.x, y: cursor.y + primary.shift };
	const point = refineAlong( shifted, primary, axis, probesAt );
	const probes = probesAt( point );
	return {
		point,
		probes,
		fitX: holds( probes, fitX, "x" ) ? fitX : null,
		fitY: holds( probes, fitY, "y" ) ? fitY : null
	};
};

export const snapShape = (
	host: HTMLElement,
	cursor: Point,
	probesAt: ( cursor: Point ) => ShapeProbes,
	options: SnapOptions
): Snap => {
	const probes = probesAt( cursor );
	const hovered = hoveredRect( host, cursor );
	const { vertical, horizontal } = edgesAround( host, probes, options, crossOffsets );
	const nudgedX = probesAt( { x: cursor.x + 1, y: cursor.y } );
	const nudgedY = probesAt( { x: cursor.x, y: cursor.y + 1 } );
	const fitX = bestFit( probes.xs, nudgedX.xs, vertical, options.from );
	const fitY = bestFit( probes.ys, nudgedY.ys, horizontal, options.from );
	const toShape = shapeFit( probes, nudgedX, nudgedY, options );
	const nearestAxis = Math.min( fitX?.distance ?? Infinity, fitY?.distance ?? Infinity );
	if ( toShape && toShape.distance < nearestAxis ) {
		return onShapeSnap(
			{ x: cursor.x + toShape.shift.x, y: cursor.y + toShape.shift.y },
			toShape.onShape,
			"measurement",
			hovered
		);
	}
	const settled = settleFits( cursor, fitX, fitY, probesAt );
	const middle = {
		x: settled.probes.xs[centerProbe] ?? settled.point.x,
		y: settled.probes.ys[centerProbe] ?? settled.point.y
	};
	return snapAt( settled.point, middle, settled.fitX, settled.fitY, hovered );
};

const pointProbes = ( point: Point ): ShapeProbes => ( {
	xs: [ point.x ],
	ys: [ point.y ],
	points: [ point ],
	centerIndex: 0,
	rowProbes: [],
	columnProbes: []
} );

const isOnlyPastPixelEdge = (
	edge: Edge | null,
	otherAxis: Edge | null,
	along: number,
	orientation: Orientation
) => {
	if ( !edge || otherAxis || edge.target.kind !== "pixels" ) return false;
	const { rect } = edge.target;
	const [ start, length ] = orientation === "vertical"
		? [ rect.top, rect.height ]
		: [ rect.left, rect.width ];
	return along < start || along > start + length;
};

export const snapPoint = (
	host: HTMLElement,
	viewportPoint: Point,
	options: SnapOptions
): Snap => {
	const hovered = hoveredRect( host, viewportPoint );
	const onShape = nearestShapePoint( viewportPoint, options.shapes );
	if ( onShape ) return onShapeSnap( onShape, onShape, "measurement", hovered );
	const { vertical, horizontal, contours } = edgesAround(
		host,
		pointProbes( viewportPoint ),
		options,
		gridOffsets
	);
	const snappedX = nearestEdge( viewportPoint.x, vertical );
	const snappedY = nearestEdge( viewportPoint.y, horizontal );
	const [ contour = null ] = contours;
	const reachesOnlyPastPixels =
		isOnlyPastPixelEdge( snappedX, snappedY, viewportPoint.y, "vertical" )
		|| isOnlyPastPixelEdge( snappedY, snappedX, viewportPoint.x, "horizontal" );
	if ( contour && ( ( !snappedX && !snappedY ) || reachesOnlyPastPixels ) ) {
		return onShapeSnap( contour, contour, "pixels", hovered );
	}
	const fit = ( edge: Edge | null, position: number ): Fit | null =>
		edge
			? {
				edge,
				shift: edge.position - position,
				index: 0,
				distance: Math.abs( edge.position - position )
			}
			: null;
	const fitX = fit( snappedX, viewportPoint.x );
	const fitY = fit( snappedY, viewportPoint.y );
	return snapAt(
		{ x: viewportPoint.x + ( fitX?.shift ?? 0 ), y: viewportPoint.y + ( fitY?.shift ?? 0 ) },
		viewportPoint,
		fitX,
		fitY,
		hovered
	);
};
