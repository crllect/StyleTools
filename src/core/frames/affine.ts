import type { BoxModel } from "../elements/boxModel";
import type { BoxQuads, Quad } from "../elements/transforms";
import type { Point, Rect } from "../overlay/geometry";

export type Affine = [ number, number, number, number, number, number ];

export type PlacedBox = { box: BoxModel; quads: BoxQuads | null };

const tolerance = 1e-6;

const boxKeys = [ "margin", "border", "padding", "content" ] as const;

export const identity: Affine = [ 1, 0, 0, 1, 0, 0 ];

export const translation = ( x: number, y: number ): Affine => [ 1, 0, 0, 1, x, y ];

export const compose = ( outer: Affine, inner: Affine ): Affine => {
	const [ a, b, c, d, e, f ] = outer;
	const [ innerA, innerB, innerC, innerD, innerE, innerF ] = inner;
	return [
		a * innerA + c * innerB,
		b * innerA + d * innerB,
		a * innerC + c * innerD,
		b * innerC + d * innerD,
		a * innerE + c * innerF + e,
		b * innerE + d * innerF + f
	];
};

export const composeAll = ( matrices: Affine[] ) => matrices.reduce( compose, identity );

export const applyAffine = ( [ a, b, c, d, e, f ]: Affine, { x, y }: Point ): Point => ( {
	x: a * x + c * y + e,
	y: b * x + d * y + f
} );

export const invertAffine = ( [ a, b, c, d, e, f ]: Affine ): Affine | null => {
	const determinant = a * d - b * c;
	if ( Math.abs( determinant ) < tolerance ) return null;
	return [
		d / determinant,
		-b / determinant,
		-c / determinant,
		a / determinant,
		( c * f - d * e ) / determinant,
		( b * e - a * f ) / determinant
	];
};

export const affineFromQuad = ( quad: Quad, width: number, height: number ): Affine => {
	const [ topLeft, topRight, , bottomLeft ] = quad;
	if ( width <= 0 || height <= 0 ) return translation( topLeft.x, topLeft.y );
	return [
		( topRight.x - topLeft.x ) / width,
		( topRight.y - topLeft.y ) / width,
		( bottomLeft.x - topLeft.x ) / height,
		( bottomLeft.y - topLeft.y ) / height,
		topLeft.x,
		topLeft.y
	];
};

const isNear = ( value: number, target: number ) => Math.abs( value - target ) < tolerance;

export const isTranslation = ( [ a, b, c, d ]: Affine ) =>
	isNear( a, 1 ) && isNear( b, 0 ) && isNear( c, 0 ) && isNear( d, 1 );

export const cornersOfRect = ( { left, top, width, height }: Rect ): Quad => [
	{ x: left, y: top },
	{ x: left + width, y: top },
	{ x: left + width, y: top + height },
	{ x: left, y: top + height }
];

export const mapQuad = ( matrix: Affine, quad: Quad ): Quad =>
	quad.map( ( corner ) => applyAffine( matrix, corner ) ) as Quad;

export const boundsOfPoints = ( points: Point[] ): Rect => {
	const xs = points.map( ( point ) => point.x );
	const ys = points.map( ( point ) => point.y );
	const left = Math.min( ...xs );
	const top = Math.min( ...ys );
	return { left, top, width: Math.max( ...xs ) - left, height: Math.max( ...ys ) - top };
};

export const mapRectBounds = ( matrix: Affine, rect: Rect ): Rect =>
	boundsOfPoints( mapQuad( matrix, cornersOfRect( rect ) ) );

const shiftRect = ( rect: Rect, x: number, y: number ): Rect => ( {
	...rect,
	left: rect.left + x,
	top: rect.top + y
} );

const mapBoxQuads = ( matrix: Affine, box: BoxModel, quads: BoxQuads | null ): BoxQuads => {
	const quadOf = ( key: typeof boxKeys[number] ) =>
		mapQuad( matrix, quads ? quads[key] : cornersOfRect( box[key] ) );
	return {
		margin: quadOf( "margin" ),
		border: quadOf( "border" ),
		padding: quadOf( "padding" ),
		content: quadOf( "content" )
	};
};

export const placeBox = (
	matrix: Affine,
	box: BoxModel,
	quads: BoxQuads | null
): PlacedBox => {
	if ( quads === null && isTranslation( matrix ) ) {
		const [ , , , , x, y ] = matrix;
		return {
			box: {
				margin: shiftRect( box.margin, x, y ),
				border: shiftRect( box.border, x, y ),
				padding: shiftRect( box.padding, x, y ),
				content: shiftRect( box.content, x, y )
			},
			quads: null
		};
	}
	return { box, quads: mapBoxQuads( matrix, box, quads ) };
};

export const placedBounds = ( { box, quads }: PlacedBox ): Rect =>
	quads ? boundsOfPoints( quads.border ) : box.border;
