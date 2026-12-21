import { describe, expect, test } from "bun:test";
import { anchorOf, hasMovedWithScroll, isShownInTile, scrollStopsOf, tileOf } from "../../src/core/capture/page/shotPlan";

describe("scrollStopsOf", () => {
	test("steps one viewport at a time and ends flush with the bottom", () => {
		expect( scrollStopsOf( 3000, 800, 16_384 ) ).toEqual( [ 0, 800, 1600, 2200 ] );
	});

	test("a page that fits takes one stop", () => {
		expect( scrollStopsOf( 800, 800, 16_384 ) ).toEqual( [ 0 ] );
		expect( scrollStopsOf( 500, 800, 16_384 ) ).toEqual( [ 0 ] );
	});

	test("stops at the height cap", () => {
		expect( scrollStopsOf( 20_000, 800, 2000 ) ).toEqual( [ 0, 800, 1600 ] );
	});

	test("an empty viewport takes one stop instead of looping", () => {
		expect( scrollStopsOf( 3000, 0, 16_384 ) ).toEqual( [ 0 ] );
	});
});

describe("tileOf", () => {
	test("the first tile is copied whole", () => {
		expect( tileOf( { top: 0, rows: 1600, covered: 0, limit: 6000 } ) ).toEqual( {
			sourceTop: 0,
			targetTop: 0,
			rows: 1600
		} );
	});

	test("a tile that overlaps the last one only adds the new rows", () => {
		expect( tileOf( { top: 4400, rows: 1600, covered: 4800, limit: 6000 } ) ).toEqual( {
			sourceTop: 400,
			targetTop: 4800,
			rows: 1200
		} );
	});

	test("rows past the limit are dropped", () => {
		expect( tileOf( { top: 3200, rows: 1600, covered: 3200, limit: 4000 } ) ).toEqual( {
			sourceTop: 0,
			targetTop: 3200,
			rows: 800
		} );
	});

	test("a tile with nothing new is skipped", () => {
		expect( tileOf( { top: 1600, rows: 1600, covered: 3200, limit: 6000 } ) ).toBeNull();
		expect( tileOf( { top: 4000, rows: 1600, covered: 4000, limit: 4000 } ) ).toBeNull();
	});
});

describe("fixed elements", () => {
	const viewport = { width: 1200, height: 800 };

	test("full-viewport layers are backdrops, the rest anchor to the nearer edge", () => {
		expect( anchorOf( { top: 0, width: 1200, height: 800 }, viewport ) ).toBe( "backdrop" );
		expect( anchorOf( { top: 0, width: 1200, height: 60 }, viewport ) ).toBe( "top" );
		expect( anchorOf( { top: 740, width: 1200, height: 60 }, viewport ) ).toBe( "bottom" );
		expect( anchorOf( { top: 300, width: 200, height: 100 }, viewport ) ).toBe( "top" );
	});

	test("top bars show in the first tile, bottom bars in the last, backdrops in all", () => {
		expect( [ 0, 1, 2 ].map( ( index ) => isShownInTile( "top", index, 3 ) ) ).toEqual( [
			true,
			false,
			false
		] );
		expect( [ 0, 1, 2 ].map( ( index ) => isShownInTile( "bottom", index, 3 ) ) ).toEqual( [
			false,
			false,
			true
		] );
		expect( [ 0, 1, 2 ].map( ( index ) => isShownInTile( "backdrop", index, 3 ) ) ).toEqual( [
			true,
			true,
			true
		] );
		expect( isShownInTile( "bottom", 0, 1 ) ).toBe( true );
	});

	test("an element that kept its place while the page scrolled is fixed to the viewport", () => {
		expect( hasMovedWithScroll( 12, 12.2 ) ).toBe( false );
		expect( hasMovedWithScroll( 12, -788 ) ).toBe( true );
	});
});
