import type { Point } from "../overlay/geometry";

export type PixelSegment = { position: number; start: number; end: number };

export type PixelEdgesNear = {
	vertical: PixelSegment[];
	horizontal: PixelSegment[];
	contour: Point | null;
	rowCrossing: number | null;
	columnCrossing: number | null;
};

export type PixelPatch = {
	data: Uint8ClampedArray;
	width: number;
	height: number;
	originX: number;
	originY: number;
	scale: number;
};

type Strengths = { vertical: Int16Array; horizontal: Int16Array };

export const edgeThreshold = 24;
const minimumRun = 4;
const channels = 4;

export const noPixelEdges: PixelEdgesNear = {
	vertical: [],
	horizontal: [],
	contour: null,
	rowCrossing: null,
	columnCrossing: null
};

const channelAt = ( { data, width }: PixelPatch, x: number, y: number, channel: number ) => {
	const index = ( y * width + x ) * channels;
	const alpha = data[index + 3] ?? 0;
	return channel === 3 ? alpha : ( ( data[index + channel] ?? 0 ) * alpha ) / 255;
};

const signedContrast = ( patch: PixelPatch, x1: number, y1: number, x2: number, y2: number ) => {
	let strongest = 0;
	for ( let channel = 0; channel < channels; channel++ ) {
		const difference = channelAt( patch, x2, y2, channel )
			- channelAt( patch, x1, y1, channel );
		if ( Math.abs( difference ) > Math.abs( strongest ) ) strongest = difference;
	}
	return Math.round( strongest );
};

const strengthsOf = ( patch: PixelPatch ): Strengths => {
	const { width, height } = patch;
	const vertical = new Int16Array( width * height );
	const horizontal = new Int16Array( width * height );
	for ( let y = 0; y < height; y++ ) {
		for ( let x = 0; x < width; x++ ) {
			const index = y * width + x;
			vertical[index] = x === 0 ? 0 : signedContrast( patch, x - 1, y, x, y );
			horizontal[index] = y === 0 ? 0 : signedContrast( patch, x, y - 1, x, y );
		}
	}
	return { vertical, horizontal };
};

const strengthAt = ( map: Int16Array, patch: PixelPatch, x: number, y: number ) =>
	x < 0 || y < 0 || x >= patch.width || y >= patch.height
		? 0
		: Math.abs( map[y * patch.width + x] ?? 0 );

const isVerticalEdge = ( strengths: Strengths, patch: PixelPatch, x: number, y: number ) => {
	const strength = strengthAt( strengths.vertical, patch, x, y );
	return strength >= edgeThreshold
		&& strength >= strengthAt( strengths.vertical, patch, x - 1, y )
		&& strength > strengthAt( strengths.vertical, patch, x + 1, y );
};

const isHorizontalEdge = ( strengths: Strengths, patch: PixelPatch, x: number, y: number ) => {
	const strength = strengthAt( strengths.horizontal, patch, x, y );
	return strength >= edgeThreshold
		&& strength >= strengthAt( strengths.horizontal, patch, x, y - 1 )
		&& strength > strengthAt( strengths.horizontal, patch, x, y + 1 );
};

const runsAlong = (
	count: number,
	length: number,
	isEdge: ( across: number, along: number ) => boolean
) => {
	const runs: { across: number; start: number; end: number }[] = [];
	for ( let across = 1; across < count; across++ ) {
		let runStart = -1;
		for ( let along = 0; along <= length; along++ ) {
			const edge = along < length && isEdge( across, along );
			if ( edge && runStart < 0 ) runStart = along;
			if ( !edge && runStart >= 0 ) {
				if ( along - runStart >= minimumRun ) {
					runs.push( { across, start: runStart, end: along } );
				}
				runStart = -1;
			}
		}
	}
	return runs;
};

const straightSegments = ( patch: PixelPatch, strengths: Strengths ) => {
	const { originX, originY, scale } = patch;
	const vertical = runsAlong(
		patch.width,
		patch.height,
		( x, y ) => isVerticalEdge( strengths, patch, x, y )
	)
		.map( ( { across, start, end } ) => ( {
			position: ( originX + across ) / scale,
			start: ( originY + start ) / scale,
			end: ( originY + end ) / scale
		} ) );
	const horizontal = runsAlong(
		patch.height,
		patch.width,
		( y, x ) => isHorizontalEdge( strengths, patch, x, y )
	)
		.map( ( { across, start, end } ) => ( {
			position: ( originY + across ) / scale,
			start: ( originX + start ) / scale,
			end: ( originX + end ) / scale
		} ) );
	return { vertical, horizontal };
};

const diagonalStep = 0.4142;

const isGradientPeak = ( strengths: Strengths, patch: PixelPatch, x: number, y: number ) => {
	const index = y * patch.width + x;
	const gx = strengths.vertical[index] ?? 0;
	const gy = strengths.horizontal[index] ?? 0;
	const magnitude = Math.max( Math.abs( gx ), Math.abs( gy ) );
	if ( magnitude < edgeThreshold ) return false;
	const magnitudeAt = ( atX: number, atY: number ) =>
		Math.max(
			strengthAt( strengths.vertical, patch, atX, atY ),
			strengthAt( strengths.horizontal, patch, atX, atY )
		);
	const ratio = Math.min( Math.abs( gx ), Math.abs( gy ) ) / magnitude;
	const stepX = Math.abs( gx ) >= Math.abs( gy ) || ratio > diagonalStep ? Math.sign( gx ) : 0;
	const stepY = Math.abs( gy ) >= Math.abs( gx ) || ratio > diagonalStep ? Math.sign( gy ) : 0;
	return magnitude >= magnitudeAt( x - stepX, y - stepY )
		&& magnitude > magnitudeAt( x + stepX, y + stepY );
};

const boundaryPoint = ( strengths: Strengths, patch: PixelPatch, x: number, y: number ) => {
	const index = y * patch.width + x;
	const isAcrossX = Math.abs( strengths.vertical[index] ?? 0 )
		>= Math.abs( strengths.horizontal[index] ?? 0 );
	return {
		x: ( patch.originX + x + ( isAcrossX ? 0 : 0.5 ) ) / patch.scale,
		y: ( patch.originY + y + ( isAcrossX ? 0.5 : 0 ) ) / patch.scale
	};
};

const contourOf = (
	patch: PixelPatch,
	strengths: Strengths,
	point: Point,
	distance: number
): Point | null => {
	let nearest: Point | null = null;
	let nearestDistance = distance;
	const reach = Math.ceil( distance * patch.scale ) + 1;
	const centerX = Math.floor( point.x * patch.scale - patch.originX );
	const centerY = Math.floor( point.y * patch.scale - patch.originY );
	const lastY = Math.min( patch.height - 1, centerY + reach );
	const lastX = Math.min( patch.width - 1, centerX + reach );
	for ( let y = Math.max( 1, centerY - reach ); y <= lastY; y++ ) {
		for ( let x = Math.max( 1, centerX - reach ); x <= lastX; x++ ) {
			if ( !isGradientPeak( strengths, patch, x, y ) ) continue;
			const candidate = boundaryPoint( strengths, patch, x, y );
			const away = Math.hypot( candidate.x - point.x, candidate.y - point.y );
			if ( away <= nearestDistance ) {
				nearest = candidate;
				nearestDistance = away;
			}
		}
	}
	return nearest;
};

const strongestCrossing = (
	count: number,
	center: number,
	reach: number,
	strengthAtIndex: ( index: number ) => number,
	isPeak: ( index: number ) => boolean
) => {
	let best: { index: number; strength: number } | null = null;
	for ( let index = 1; index < count; index++ ) {
		if ( Math.abs( index - center ) > reach || !isPeak( index ) ) continue;
		const strength = strengthAtIndex( index );
		const isBetter = !best
			|| strength > best.strength
			|| ( strength === best.strength
				&& Math.abs( index - center ) < Math.abs( best.index - center ) );
		if ( isBetter ) best = { index, strength };
	}
	return best?.index ?? null;
};

const crossingsOf = (
	patch: PixelPatch,
	strengths: Strengths,
	point: Point,
	distance: number
) => {
	const { originX, originY, scale } = patch;
	const row = Math.floor( point.y * scale ) - originY;
	const column = Math.floor( point.x * scale ) - originX;
	const reach = distance * scale;
	const rowIndex = row >= 0 && row < patch.height
		? strongestCrossing(
			patch.width,
			point.x * scale - originX,
			reach,
			( x ) => strengthAt( strengths.vertical, patch, x, row ),
			( x ) => isVerticalEdge( strengths, patch, x, row )
		)
		: null;
	const columnIndex = column >= 0 && column < patch.width
		? strongestCrossing(
			patch.height,
			point.y * scale - originY,
			reach,
			( y ) => strengthAt( strengths.horizontal, patch, column, y ),
			( y ) => isHorizontalEdge( strengths, patch, column, y )
		)
		: null;
	return {
		rowCrossing: rowIndex === null ? null : ( originX + rowIndex ) / scale,
		columnCrossing: columnIndex === null ? null : ( originY + columnIndex ) / scale
	};
};

export const patchEdges = (
	patch: PixelPatch,
	point: Point,
	distance: number,
	includeStraight: boolean
): PixelEdgesNear => {
	const strengths = strengthsOf( patch );
	return {
		...( includeStraight
			? straightSegments( patch, strengths )
			: { vertical: [], horizontal: [] } ),
		contour: contourOf( patch, strengths, point, distance ),
		...crossingsOf( patch, strengths, point, distance )
	};
};

export const segmentsNear = (
	segments: PixelSegment[],
	position: number,
	along: number,
	distance: number
) => segments.filter( ( segment ) =>
	Math.abs( segment.position - position ) <= distance
	&& along >= segment.start - distance
	&& along <= segment.end + distance
);
