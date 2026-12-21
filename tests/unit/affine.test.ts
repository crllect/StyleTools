import { describe, expect, test } from "bun:test";
import type { BoxModel } from "../../src/core/elements/boxModel";
import type { Affine } from "../../src/core/frames/affine";
import { affineFromQuad, applyAffine, compose, composeAll, cornersOfRect, invertAffine, isTranslation, mapRectBounds, placeBox, placedBounds, translation } from "../../src/core/frames/affine";

const rect = ( left: number, top: number, width: number, height: number ) => ( {
	left,
	top,
	width,
	height
} );

const box: BoxModel = {
	margin: rect( 0, 0, 40, 30 ),
	border: rect( 5, 5, 30, 20 ),
	padding: rect( 6, 6, 28, 18 ),
	content: rect( 8, 8, 24, 14 )
};

const halfScale: Affine = [ 0.5, 0, 0, 0.5, 100, 50 ];

const quarterTurn: Affine = [ 0, 1, -1, 0, 0, 0 ];

const expectPoint = ( actual: { x: number; y: number }, x: number, y: number ) => {
	expect( actual.x ).toBeCloseTo( x, 6 );
	expect( actual.y ).toBeCloseTo( y, 6 );
};

describe("compose", () => {
	test("applies the inner matrix first", () => {
		const matrix = compose( halfScale, translation( 10, 20 ) );
		expectPoint( applyAffine( matrix, { x: 0, y: 0 } ), 105, 60 );
	});

	test("chains an outer frame, a scrolled middle frame and an element", () => {
		const matrix = composeAll( [ translation( 30, 40 ), halfScale, translation( 0, -200 ) ] );
		expectPoint( applyAffine( matrix, { x: 20, y: 300 } ), 140, 140 );
	});
});

describe("invertAffine", () => {
	test("maps viewport points back into the frame", () => {
		const inverse = invertAffine( halfScale );
		expect( inverse ).not.toBeNull();
		if ( inverse ) expectPoint( applyAffine( inverse, { x: 110, y: 60 } ), 20, 20 );
	});

	test("gives null for a flattened frame", () => {
		expect( invertAffine( [ 0, 0, 0, 1, 5, 5 ] ) ).toBeNull();
	});
});

describe("affineFromQuad", () => {
	test("fits a scaled content quad", () => {
		const quad = cornersOfRect( rect( 100, 50, 150, 75 ) );
		const matrix = affineFromQuad( quad, 300, 150 );
		expect( matrix ).toEqual( [ 0.5, 0, 0, 0.5, 100, 50 ] );
	});

	test("fits a rotated content quad", () => {
		const quad = cornersOfRect( rect( 0, 0, 100, 50 ) ).map( ( corner ) =>
			applyAffine( quarterTurn, corner )
		) as ReturnType<typeof cornersOfRect>;
		const matrix = affineFromQuad( quad, 100, 50 );
		matrix.forEach( ( value, index ) =>
			expect( value ).toBeCloseTo( quarterTurn[index] ?? 0, 6 )
		);
	});

	test("falls back to a translation for an empty frame", () => {
		const quad = cornersOfRect( rect( 7, 9, 0, 0 ) );
		expect( affineFromQuad( quad, 0, 0 ) ).toEqual( translation( 7, 9 ) );
	});
});

describe("placeBox", () => {
	test("shifts the box when the chain only translates", () => {
		const placed = placeBox( translation( 10, 20 ), box, null );
		expect( placed.quads ).toBeNull();
		expect( placed.box.border ).toEqual( rect( 15, 25, 30, 20 ) );
		expect( placedBounds( placed ) ).toEqual( rect( 15, 25, 30, 20 ) );
	});

	test("maps to quads when the frame is scaled and keeps the element's own size", () => {
		const placed = placeBox( halfScale, box, null );
		expect( placed.quads ).not.toBeNull();
		expect( placed.box.border.width ).toBe( 30 );
		const bounds = placedBounds( placed );
		expect( bounds.left ).toBeCloseTo( 102.5, 6 );
		expect( bounds.top ).toBeCloseTo( 52.5, 6 );
		expect( bounds.width ).toBeCloseTo( 15, 6 );
		expect( bounds.height ).toBeCloseTo( 10, 6 );
	});

	test("maps a rotated element's own quads", () => {
		const quads = {
			margin: cornersOfRect( box.margin ),
			border: cornersOfRect( box.border ),
			padding: cornersOfRect( box.padding ),
			content: cornersOfRect( box.content )
		};
		const placed = placeBox( translation( 100, 0 ), box, quads );
		expectPoint( placed.quads?.border[0] ?? { x: 0, y: 0 }, 105, 5 );
	});
});

describe("mapRectBounds", () => {
	test("bounds a rotated rectangle", () => {
		expect( mapRectBounds( quarterTurn, rect( 0, 0, 100, 50 ) ) ).toEqual(
			rect( -50, 0, 50, 100 )
		);
	});

	test("recognises translations", () => {
		expect( isTranslation( translation( 3, 4 ) ) ).toBe( true );
		expect( isTranslation( halfScale ) ).toBe( false );
	});
});
