import { describe, expect, test } from "bun:test";
import type { PixelPatch } from "../../src/core/color/patchEdges";
import { patchEdges, segmentsNear } from "../../src/core/color/patchEdges";

const size = 64;

const patchOf = (
	isInk: ( x: number, y: number ) => boolean,
	{ originX = 0, originY = 0, scale = 1 } = {}
): PixelPatch => {
	const data = new Uint8ClampedArray( size * size * 4 );
	for ( let y = 0; y < size; y++ ) {
		for ( let x = 0; x < size; x++ ) {
			const index = ( y * size + x ) * 4;
			const value = isInk( x + 0.5, y + 0.5 ) ? 0 : 255;
			data.set( [ value, value, value, 255 ], index );
		}
	}
	return { data, width: size, height: size, originX, originY, scale };
};

const center = { x: 32, y: 32 };
const radius = 20;
const disc = ( x: number, y: number ) => Math.hypot( x - center.x, y - center.y ) <= radius;

describe("patchEdges", () => {
	test("finds a straight vertical edge as one segment at the pixel boundary", () => {
		const edges = patchEdges( patchOf( ( x ) => x < 20 ), { x: 22, y: 30 }, 6, true );
		expect( edges.vertical ).toEqual( [ { position: 20, start: 0, end: size } ] );
		expect( edges.horizontal ).toEqual( [] );
		expect( edges.rowCrossing ).toBe( 20 );
		expect( edges.columnCrossing ).toBeNull();
	});

	test("maps patch pixels to viewport coordinates through origin and scale", () => {
		const edges = patchEdges(
			patchOf( ( _x, y ) => y < 10, { originX: 100, originY: 40, scale: 2 } ),
			{ x: 60, y: 26 },
			6,
			true
		);
		expect( edges.horizontal ).toEqual( [ { position: 25, start: 50, end: 82 } ] );
		expect( edges.columnCrossing ).toBe( 25 );
	});

	test("leaves out runs shorter than four pixels", () => {
		const edges = patchEdges(
			patchOf( ( x, y ) => x < 20 && y < 3 ),
			{ x: 20, y: 2 },
			6,
			true
		);
		expect( edges.vertical ).toEqual( [] );
	});

	test("finds a contour point on a disc from outside", () => {
		for ( let step = 0; step < 10; step++ ) {
			const angle = ( step / 10 ) * Math.PI * 2;
			const outside = {
				x: center.x + Math.cos( angle ) * ( radius + 4 ),
				y: center.y + Math.sin( angle ) * ( radius + 4 )
			};
			const { contour } = patchEdges( patchOf( disc ), outside, 6, false );
			expect( contour ).not.toBeNull();
			const away = Math.hypot(
				( contour?.x ?? 0 ) - center.x,
				( contour?.y ?? 0 ) - center.y
			);
			expect( Math.abs( away - radius ) ).toBeLessThanOrEqual( 1 );
		}
	});

	test("finds the contour of a 45 degree line", () => {
		const { contour } = patchEdges( patchOf( ( x, y ) => y > x ), { x: 30, y: 26 }, 6, false );
		expect( contour ).not.toBeNull();
		expect( Math.abs( ( contour?.y ?? 0 ) - ( contour?.x ?? 0 ) ) ).toBeLessThanOrEqual( 1 );
	});

	test("finds the row and column crossings of a disc", () => {
		const left = patchEdges(
			patchOf( disc ),
			{ x: center.x - radius - 3, y: center.y },
			6,
			false
		);
		expect( left.rowCrossing ).toBe( center.x - radius );
		const top = patchEdges(
			patchOf( disc ),
			{ x: center.x, y: center.y - radius - 3 },
			6,
			false
		);
		expect( top.columnCrossing ).toBe( center.y - radius );
	});

	test("finds nothing on a flat patch", () => {
		const edges = patchEdges( patchOf( () => false ), center, 6, true );
		expect( edges ).toEqual( {
			vertical: [],
			horizontal: [],
			contour: null,
			rowCrossing: null,
			columnCrossing: null
		} );
	});

	test("treats a transparent area next to ink as an edge", () => {
		const data = new Uint8ClampedArray( size * size * 4 );
		for ( let y = 0; y < size; y++ ) {
			for ( let x = 30; x < size; x++ ) data.set( [ 10, 20, 30, 255 ], ( y * size + x ) * 4 );
		}
		const edges = patchEdges(
			{ data, width: size, height: size, originX: 0, originY: 0, scale: 1 },
			{ x: 32, y: 20 },
			6,
			true
		);
		expect( edges.vertical.map( ( { position } ) => position ) ).toEqual( [ 30 ] );
	});
});

describe("segmentsNear", () => {
	test("keeps segments within reach across and along", () => {
		const kept = { position: 10, start: 0, end: 20 };
		const segments = [
			kept,
			{ position: 30, start: 0, end: 20 },
			{ position: 12, start: 40, end: 60 }
		];
		expect( segmentsNear( segments, 14, 22, 6 ) ).toEqual( [ kept ] );
	});
});
