import { describe, expect, test } from "bun:test";
import { readableValue, shortestBox, tidyDeclarations, trimmedOffsets, withoutBorderBox } from "../../src/core/capture/css/tidy";

describe("readableValue", () => {
	test("turns rgb into short hex and zero pixels into zero", () => {
		expect( readableValue( "background: rgb(255, 255, 255) 0px 0px;" ) ).toBe(
			"background: #fff 0 0;"
		);
	});

	test("leaves quoted strings and urls alone", () => {
		expect( readableValue( "content: \"#aabbcc 0px rgb(1, 2, 3)\";" ) ).toBe(
			"content: \"#aabbcc 0px rgb(1, 2, 3)\";"
		);
		expect( readableValue( "background: url(\"a.svg#ffffff\") 0px 0px;" ) ).toBe(
			"background: url(\"a.svg#ffffff\") 0 0;"
		);
	});

	test("keeps zero pixels inside calc", () => {
		expect( readableValue( "width: calc(100% - 0px);" ) ).toBe( "width: calc(100% - 0px);" );
	});

	test("writes shadows inset first and color last", () => {
		expect( readableValue( "box-shadow: rgba(0, 0, 0, 0.1) 0px 0px 0px 1px inset;" ) ).toBe(
			"box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.1);"
		);
	});
});

describe("tidyDeclarations", () => {
	test("combines a single-value border", () => {
		expect(
			tidyDeclarations( [
				"border-width: 1px;",
				"border-style: solid;",
				"border-color: rgb(0, 0, 0);"
			] )
		)
			.toEqual( [ "border: 1px solid #000;" ] );
	});

	test("writes a lone border-style none as border 0", () => {
		expect( tidyDeclarations( [ "border-style: none;" ] ) ).toEqual( [ "border: 0;" ] );
	});

	test("drops offsets a static element ignores", () => {
		expect( tidyDeclarations( [ "top: 4px;", "left: 2px;", "color: red;" ] ) ).toEqual( [
			"color: red;"
		] );
	});

	test("keeps a relative element's non-zero offsets", () => {
		expect( tidyDeclarations( [ "position: relative;", "top: 0px;", "left: -10px;" ] ) )
			.toEqual(
				[ "position: relative;", "left: -10px;" ]
			);
	});

	test("keeps an authored right instead of the computed left", () => {
		expect(
			tidyDeclarations(
				[
					"position: absolute;",
					"top: 4px;",
					"right: 12px;",
					"bottom: 20px;",
					"left: 120px;",
					"width: 16px;",
					"height: 16px;"
				],
				new Set( [ "top", "right" ] )
			)
		)
			.toEqual( [
				"position: absolute;",
				"top: 4px;",
				"right: 12px;",
				"width: 16px;",
				"height: 16px;"
			] );
	});

	test("drops both offsets of an axis nothing authored", () => {
		expect(
			tidyDeclarations(
				[ "position: absolute;", "inset: 3px 0px 9px 0px;" ],
				new Set( [ "left" ] )
			)
		)
			.toEqual( [ "position: absolute;", "left: 0;" ] );
	});

	test("keeps all four authored offsets as inset", () => {
		expect(
			tidyDeclarations(
				[ "position: absolute;", "inset: 0px;", "width: 50%;" ],
				new Set( [ "top", "right", "bottom", "left" ] )
			)
		)
			.toEqual( [ "position: absolute;", "inset: 0;", "width: 50%;" ] );
	});

	test("keeps a relative element's authored bottom", () => {
		expect(
			trimmedOffsets(
				[ "position: relative;", "top: -6px;", "bottom: 6px;" ],
				"relative",
				new Set( [ "bottom" ] )
			)
		)
			.toEqual( [ "position: relative;", "bottom: 6px;" ] );
	});

	test("guesses from computed sides without authored data", () => {
		expect(
			tidyDeclarations( [
				"position: absolute;",
				"top: 4px;",
				"right: 12px;",
				"bottom: 20px;",
				"left: 120px;",
				"width: 16px;",
				"height: 16px;"
			] )
		)
			.toEqual( [
				"position: absolute;",
				"top: 4px;",
				"left: 120px;",
				"width: 16px;",
				"height: 16px;"
			] );
	});

	test("combines transition longhands", () => {
		expect(
			tidyDeclarations( [
				"transition-property: opacity;",
				"transition-duration: 0.2s;",
				"transition-timing-function: ease;"
			] )
		)
			.toEqual( [ "transition: opacity 0.2s;" ] );
	});
});

test("withoutBorderBox removes only box-sizing border-box", () => {
	expect( withoutBorderBox( [ "box-sizing: border-box;", "color: red;" ] ) ).toEqual( [
		"color: red;"
	] );
});

describe("srgb colors", () => {
	test("writes color(srgb) as rgba or hex when it maps to whole channels", () => {
		expect(
			readableValue(
				"filter: drop-shadow(color(srgb 0.0901961 0.196078 0.121569 / 0.22) 9.6px 13.8px 0px);"
			)
		)
			.toBe( "filter: drop-shadow(rgba(23, 50, 31, 0.22) 9.6px 13.8px 0);" );
		expect( readableValue( "color: color(srgb 1 1 1);" ) ).toBe( "color: #fff;" );
	});

	test("leaves a color(srgb) that doesn't fit 8-bit channels alone", () => {
		expect( readableValue( "color: color(srgb 0.1234 0.5 1.2);" ) ).toBe(
			"color: color(srgb 0.1234 0.5 1.2);"
		);
	});
});

test("shortestBox writes the shortest equal box shorthand", () => {
	expect( shortestBox( [ "0", "0", "0", "0" ] ) ).toBe( "0" );
	expect( shortestBox( [ "1px", "2px", "1px", "2px" ] ) ).toBe( "1px 2px" );
	expect( shortestBox( [ "1px", "2px", "3px", "2px" ] ) ).toBe( "1px 2px 3px" );
	expect( shortestBox( [ "1px", "2px", "3px", "4px" ] ) ).toBe( "1px 2px 3px 4px" );
});
