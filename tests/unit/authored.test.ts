import { describe, expect, test } from "bun:test";
import { physicalPropertyOf } from "../../src/core/capture/css/authored";

describe("physicalPropertyOf", () => {
	test("maps logical sides in horizontal writing", () => {
		expect( physicalPropertyOf( "inset-inline-end", "horizontal-tb", "ltr" ) ).toBe( "right" );
		expect( physicalPropertyOf( "inset-inline-end", "horizontal-tb", "rtl" ) ).toBe( "left" );
		expect( physicalPropertyOf( "margin-block-start", "horizontal-tb", "ltr" ) ).toBe(
			"margin-top"
		);
	});

	test("maps logical sizes", () => {
		expect( physicalPropertyOf( "inline-size", "horizontal-tb", "ltr" ) ).toBe( "width" );
		expect( physicalPropertyOf( "max-block-size", "horizontal-tb", "ltr" ) ).toBe(
			"max-height"
		);
		expect( physicalPropertyOf( "inline-size", "vertical-rl", "ltr" ) ).toBe( "height" );
	});

	test("maps sides in vertical writing", () => {
		expect( physicalPropertyOf( "inset-block-start", "vertical-rl", "ltr" ) ).toBe( "right" );
		expect( physicalPropertyOf( "inset-block-start", "vertical-lr", "ltr" ) ).toBe( "left" );
		expect( physicalPropertyOf( "inset-inline-start", "vertical-rl", "ltr" ) ).toBe( "top" );
	});

	test("leaves physical names alone", () => {
		expect( physicalPropertyOf( "width", "horizontal-tb", "ltr" ) ).toBe( "width" );
	});
});
