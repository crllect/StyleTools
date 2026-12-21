import { describe, expect, test } from "bun:test";
import { differingCss, sideValuesOf } from "../../src/pages/app/views/inspect/sideValues";
import type { CssSides, Sides } from "../../src/shared/properties";

const used = ( top: number, right: number, bottom: number, left: number ): Sides => ( {
	top,
	right,
	bottom,
	left
} );

const css = ( top: string, right: string, bottom: string, left: string ): CssSides => ( {
	top,
	right,
	bottom,
	left
} );

describe("differingCss", () => {
	test("drops a CSS value that matches the used pixels", () => {
		expect( differingCss( "24px", 24 ) ).toBeNull();
		expect( differingCss( "10.004px", 10 ) ).toBeNull();
		expect( differingCss( "", 12 ) ).toBeNull();
	});

	test("keeps keywords, percentages and other lengths", () => {
		expect( differingCss( "auto", 200 ) ).toBe( "auto" );
		expect( differingCss( "10%", 48 ) ).toBe( "10%" );
		expect( differingCss( "200px", 230 ) ).toBe( "200px" );
	});
});

describe("sideValuesOf", () => {
	test("a centered block shows used px with auto on the sides", () => {
		expect( sideValuesOf( used( 0, 200, 0, 200 ), css( "0px", "auto", "0px", "auto" ) ) )
			.toEqual( [
				{ pixels: 0, css: null },
				{ pixels: 200, css: "auto" }
			] );
	});

	test("equal sides collapse to one value", () => {
		expect( sideValuesOf( used( 8, 8, 8, 8 ), css( "8px", "8px", "8px", "8px" ) ) ).toEqual( [
			{ pixels: 8, css: null }
		] );
	});

	test("one auto side keeps all four sides", () => {
		expect( sideValuesOf( used( 0, 0, 0, 120 ), css( "0px", "0px", "0px", "auto" ) ) ).toEqual(
			[
				{ pixels: 0, css: null },
				{ pixels: 0, css: null },
				{ pixels: 0, css: null },
				{ pixels: 120, css: "auto" }
			]
		);
	});

	test("same pixels with different CSS do not collapse", () => {
		expect( sideValuesOf( used( 0, 40, 0, 40 ), css( "0px", "auto", "0px", "40px" ) ) )
			.toHaveLength(
				4
			);
	});
});
