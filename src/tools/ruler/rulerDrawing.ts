import { formatLength, rootFontSize } from "../../core/elements/units";
import type { Point, Rect } from "../../core/overlay/geometry";
import { distanceBetween, rectBetween, toViewportPoint } from "../../core/overlay/geometry";
import type { ViewportSize } from "../../core/overlay/overlay";
import { drawLabel, fillRect, overlayColors, overlayFont } from "../../core/overlay/overlayDrawing";
import { handlesOf } from "./editing";
import type { Measurement } from "./measurement";
import type { Snap, SnapKind } from "./snapping";

export type TickUnit = "px" | "rem";

type Axis = "x" | "y";

type RulerSide = "start" | "end";

export const snapColors: Record<SnapKind, string> = {
	border: "#ff2d7a",
	padding: "#22c55e",
	content: "#3b82f6",
	margin: "#f59e0b",
	outline: "#06b6d4",
	pixels: overlayColors.pixels,
	measurement: "#e5e7eb",
	grid: "#94a3b8",
	center: "#facc15"
};

const rulerThickness = 18;
const minorTickLength = 5;
const labelGap = 12;
const lineCapHalfLength = 5;
const idleOpacity = 0.55;
const handleRadius = 3;

const hairlineAt = ( position: number ) => {
	const scale = window.devicePixelRatio;
	const width = Math.max( 1, Math.round( scale ) );
	const start = Math.round( position * scale ) - Math.floor( width / 2 );
	return { start: start / scale, width: width / scale, center: ( start + width / 2 ) / scale };
};

const strokeEdges = (
	context: CanvasRenderingContext2D,
	rect: Rect,
	color: string,
	dash: number[]
) => {
	const left = hairlineAt( rect.left );
	const top = hairlineAt( rect.top );
	const right = hairlineAt( rect.left + rect.width );
	const bottom = hairlineAt( rect.top + rect.height );
	context.strokeStyle = color;
	context.lineWidth = left.width;
	context.setLineDash( dash );
	context.strokeRect(
		left.center,
		top.center,
		right.center - left.center,
		bottom.center - top.center
	);
	context.setLineDash( [] );
};
const snapDotRadius = 3;
const keepClearMargin = 28;

const tickSpacing = ( tickUnit: TickUnit ) =>
	tickUnit === "px"
		? { unitPixels: 1, unitsPerTick: 10, ticksPerLabel: 10 }
		: { unitPixels: rootFontSize(), unitsPerTick: 1, ticksPerLabel: 5 };

const drawTickLabel = (
	context: CanvasRenderingContext2D,
	axis: Axis,
	text: string,
	offset: number,
	origin: number
) => {
	context.save();
	context.translate(
		axis === "x" ? offset + 3 : origin + 3,
		axis === "x" ? origin + 2 : offset + 3
	);
	if ( axis === "y" ) context.rotate( Math.PI / 2 );
	context.textBaseline = axis === "x" ? "top" : "bottom";
	context.fillText( text, 0, 0 );
	context.restore();
};

const drawAxis = (
	context: CanvasRenderingContext2D,
	axis: Axis,
	viewport: ViewportSize,
	side: RulerSide,
	tickUnit: TickUnit
) => {
	const length = axis === "x" ? viewport.width : viewport.height;
	const scroll = axis === "x" ? window.scrollX : window.scrollY;
	const across = axis === "x" ? viewport.height : viewport.width;
	const origin = side === "start" ? 0 : across - rulerThickness;
	const { unitPixels, unitsPerTick, ticksPerLabel } = tickSpacing( tickUnit );
	const tickPixels = unitPixels * unitsPerTick;
	const firstTick = Math.floor( scroll / tickPixels );

	context.fillStyle = overlayColors.rulerBackground;
	if ( axis === "x" ) context.fillRect( 0, origin, length, rulerThickness );
	else context.fillRect( origin, 0, rulerThickness, length );
	context.fillStyle = overlayColors.rulerTick;
	context.font = overlayFont;
	context.textAlign = "left";

	for ( let tick = firstTick; tick * tickPixels < scroll + length; tick++ ) {
		const offset = Math.round( tick * tickPixels - scroll );
		const isLabelled = tick % ticksPerLabel === 0;
		const tickLength = isLabelled ? rulerThickness : minorTickLength;
		const tickStart = side === "start" ? origin + rulerThickness - tickLength : origin;
		if ( axis === "x" ) context.fillRect( offset, tickStart, 1, tickLength );
		else context.fillRect( tickStart, offset, tickLength, 1 );
		if ( isLabelled ) {
			drawTickLabel( context, axis, String( tick * unitsPerTick ), offset, origin );
		}
	}
};

const touchesBand = ( rects: Rect[], axis: Axis ) =>
	rects.some( ( rect ) =>
		axis === "x"
			? rect.top < rulerThickness + keepClearMargin
			: rect.left < rulerThickness + keepClearMargin
	);

export const edgeRulerSides = ( keepClear: Rect[] ) => ( {
	x: touchesBand( keepClear, "x" ) ? "end" as const : "start" as const,
	y: touchesBand( keepClear, "y" ) ? "end" as const : "start" as const
} );

export const drawEdgeRulers = (
	context: CanvasRenderingContext2D,
	viewport: ViewportSize,
	tickUnit: TickUnit,
	pointer: Point | null,
	keepClear: Rect[]
) => {
	const sides = edgeRulerSides( keepClear );
	drawAxis( context, "x", viewport, sides.x, tickUnit );
	drawAxis( context, "y", viewport, sides.y, tickUnit );
	if ( !pointer ) return;
	context.fillStyle = overlayColors.accent;
	const xOrigin = sides.x === "start" ? 0 : viewport.height - rulerThickness;
	const yOrigin = sides.y === "start" ? 0 : viewport.width - rulerThickness;
	context.fillRect( Math.round( pointer.x ), xOrigin, 1, rulerThickness );
	context.fillRect( yOrigin, Math.round( pointer.y ), rulerThickness, 1 );
};

type LengthText = ( pixels: number ) => string;

const drawRectangle = (
	context: CanvasRenderingContext2D,
	start: Point,
	end: Point,
	lengthText: LengthText
) => {
	const rect = rectBetween( start, end );
	fillRect( context, rect, overlayColors.accentFill );
	strokeEdges( context, rect, overlayColors.accent, [] );
	drawLabel(
		context,
		lengthText( rect.width ),
		rect.left + rect.width / 2,
		rect.top - labelGap
	);
	drawLabel(
		context,
		lengthText( rect.height ),
		rect.left - labelGap - 14,
		rect.top + rect.height / 2
	);
};

const drawLine = (
	context: CanvasRenderingContext2D,
	start: Point,
	end: Point,
	lengthText: LengthText
) => {
	const length = distanceBetween( start, end );
	const capX = length > 0 ? ( ( start.y - end.y ) / length ) * lineCapHalfLength : 0;
	const capY = length > 0 ? ( ( end.x - start.x ) / length ) * lineCapHalfLength : 0;
	context.strokeStyle = overlayColors.accent;
	context.lineWidth = 1;
	context.beginPath();
	context.moveTo( start.x, start.y );
	context.lineTo( end.x, end.y );
	for ( const point of [ start, end ] ) {
		context.moveTo( point.x - capX, point.y - capY );
		context.lineTo( point.x + capX, point.y + capY );
	}
	context.stroke();
	drawLabel(
		context,
		lengthText( length ),
		( start.x + end.x ) / 2,
		( start.y + end.y ) / 2 - labelGap
	);
};

const drawCircle = (
	context: CanvasRenderingContext2D,
	center: Point,
	edge: Point,
	lengthText: LengthText
) => {
	const radius = distanceBetween( center, edge );
	context.fillStyle = overlayColors.accentFill;
	context.strokeStyle = overlayColors.accent;
	context.lineWidth = 1;
	context.beginPath();
	context.arc( center.x, center.y, radius, 0, Math.PI * 2 );
	context.fill();
	context.moveTo( center.x, center.y );
	context.lineTo( edge.x, edge.y );
	context.stroke();
	drawLabel(
		context,
		`r ${lengthText( radius )}`,
		( center.x + edge.x ) / 2,
		( center.y + edge.y ) / 2 - labelGap
	);
};

const drawByShape = { rectangle: drawRectangle, line: drawLine, circle: drawCircle };

const drawHandle = ( context: CanvasRenderingContext2D, { x, y }: Point ) => {
	const column = hairlineAt( x );
	const row = hairlineAt( y );
	context.fillStyle = overlayColors.handleFill;
	context.strokeStyle = overlayColors.accent;
	context.lineWidth = column.width;
	context.beginPath();
	context.rect(
		column.center - handleRadius,
		row.center - handleRadius,
		handleRadius * 2,
		handleRadius * 2
	);
	context.fill();
	context.stroke();
};

export type MeasurementLook = "selected" | "hovered" | "idle";

const roundedPixels = ( pixels: number ) => Math.round( pixels * 10 ) / 10;

export const drawMeasurement = (
	context: CanvasRenderingContext2D,
	measurement: Measurement,
	look: MeasurementLook,
	unit: TickUnit
) => {
	const lengthText = ( pixels: number ) =>
		unit === "px"
			? `${roundedPixels( pixels )}px`
			: formatLength( pixels, unit, measurement.emBase );
	context.globalAlpha = look === "idle" ? idleOpacity : 1;
	drawByShape[measurement.shape](
		context,
		toViewportPoint( measurement.start ),
		toViewportPoint( measurement.end ),
		lengthText
	);
	context.globalAlpha = 1;
	if ( look === "idle" ) return;
	for ( const { point } of handlesOf( measurement ) ) {
		drawHandle( context, toViewportPoint( point ) );
	}
};

export const drawSnap = (
	context: CanvasRenderingContext2D,
	viewport: ViewportSize,
	snap: Snap
) => {
	if ( snap.hovered ) strokeEdges( context, snap.hovered, overlayColors.snapHover, [ 4, 3 ] );
	for ( const { rect, kind } of snap.snappedTo ) {
		context.globalAlpha = 0.08;
		fillRect( context, rect, snapColors[kind] );
		context.globalAlpha = 1;
		strokeEdges( context, rect, snapColors[kind], [] );
	}
	const lineX = snap.guideX ? hairlineAt( snap.guideX.position ) : null;
	const lineY = snap.guideY ? hairlineAt( snap.guideY.position ) : null;
	if ( snap.guideX && lineX ) {
		context.fillStyle = snapColors[snap.guideX.kind];
		context.fillRect( lineX.start, 0, lineX.width, viewport.height );
	}
	if ( snap.guideY && lineY ) {
		context.fillStyle = snapColors[snap.guideY.kind];
		context.fillRect( 0, lineY.start, viewport.width, lineY.width );
	}
	const dotColor = snap.onShape
		? snapColors[snap.onShapeKind]
		: snapColors[( snap.guideX ?? snap.guideY )?.kind ?? "border"];
	if ( !snap.onShape && !snap.guideX && !snap.guideY ) return;
	context.fillStyle = dotColor;
	context.beginPath();
	context.arc(
		lineX?.center ?? snap.marker.x,
		lineY?.center ?? snap.marker.y,
		snapDotRadius,
		0,
		Math.PI * 2
	);
	context.fill();
};
