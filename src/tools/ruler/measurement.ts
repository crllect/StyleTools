import { roundTo } from "../../core/elements/units";
import type { Point } from "../../core/overlay/geometry";
import { distanceBetween, rectBetween } from "../../core/overlay/geometry";
import type { MeasurePoint, MeasureSize } from "../../shared/toolViews";

export const shapes = [ "rectangle", "line", "circle" ] as const;

export type Shape = typeof shapes[number];

export type Measurement = {
	shape: Shape;
	start: Point;
	end: Point;
	emBase: number;
	anchor?: FrameAnchor;
};

const angleOf = ( { start, end }: Measurement ) => {
	const degrees = Math.atan2( start.y - end.y, end.x - start.x ) * 180 / Math.PI;
	return `${roundTo( degrees < 0 ? degrees + 360 : degrees, 1 )}°`;
};

export const pointsOf = ( { shape, start, end }: Measurement ): MeasurePoint[] => {
	if ( shape === "circle" ) {
		return [
			{ label: "Center", x: start.x, y: start.y },
			{ label: "Radius", x: end.x, y: end.y }
		];
	}
	const rect = rectBetween( start, end );
	const [ first, second ] = shape === "rectangle"
		? [ { x: rect.left, y: rect.top }, {
			x: rect.left + rect.width,
			y: rect.top + rect.height
		} ]
		: [ start, end ];
	return [
		{ label: "1", ...first },
		{ label: "2", ...second },
		{ label: "Center", x: ( start.x + end.x ) / 2, y: ( start.y + end.y ) / 2 }
	];
};

export const sizesOf = ( measurement: Measurement ): MeasureSize[] => {
	const { shape, start, end } = measurement;
	const rect = rectBetween( start, end );
	const length = distanceBetween( start, end );
	if ( shape === "rectangle" ) {
		return [
			{ label: "Width", pixels: rect.width },
			{ label: "Height", pixels: rect.height },
			{ label: "Diagonal", pixels: length }
		];
	}
	if ( shape === "line" ) {
		return [
			{ label: "Length", pixels: length },
			{ label: "Horizontal", pixels: rect.width },
			{ label: "Vertical", pixels: rect.height },
			{ label: "Angle", text: angleOf( measurement ) }
		];
	}
	return [
		{ label: "Radius", pixels: length },
		{ label: "Diameter", pixels: length * 2 }
	];
};

const squareFrom = ( start: Point, end: Point ): Point => {
	const side = Math.max( Math.abs( end.x - start.x ), Math.abs( end.y - start.y ) );
	return {
		x: start.x + Math.sign( end.x - start.x || 1 ) * side,
		y: start.y + Math.sign( end.y - start.y || 1 ) * side
	};
};

const dominantAxisFrom = ( start: Point, end: Point ): Point =>
	Math.abs( end.x - start.x ) >= Math.abs( end.y - start.y )
		? { x: end.x, y: start.y }
		: { x: start.x, y: end.y };

export const constrainEnd = ( shape: Shape, start: Point, end: Point ): Point => {
	if ( shape === "rectangle" ) return squareFrom( start, end );
	if ( shape === "line" ) return dominantAxisFrom( start, end );
	return end;
};

export type FrameAnchor = { token: string; scrollX: number; scrollY: number };

export const measurementOfRect = (
	shape: Shape,
	rect: { left: number; top: number; width: number; height: number },
	cornerRadius: number,
	emBase: number
): Measurement => {
	const left = rect.left + window.scrollX;
	const top = rect.top + window.scrollY;
	if ( shape === "rectangle" ) {
		return {
			shape,
			start: { x: left, y: top },
			end: { x: left + rect.width, y: top + rect.height },
			emBase
		};
	}
	if ( shape === "line" ) {
		const middle = top + rect.height / 2;
		return {
			shape,
			start: { x: left, y: middle },
			end: { x: left + rect.width, y: middle },
			emBase
		};
	}
	const radius = cornerRadius > 0 ? cornerRadius : Math.min( rect.width, rect.height ) / 2;
	const center = cornerRadius > 0
		? { x: left + radius, y: top + radius }
		: { x: left + rect.width / 2, y: top + rect.height / 2 };
	return { shape, start: center, end: { x: center.x + radius, y: center.y }, emBase };
};

export const measurementOfElement = ( shape: Shape, element: Element, emBase: number ) =>
	measurementOfRect(
		shape,
		element.getBoundingClientRect(),
		parseFloat( getComputedStyle( element ).borderTopLeftRadius ) || 0,
		emBase
	);
