import { describe, expect, test } from "bun:test";
import { errorText, isRgb, isRgbList, maxEngineColors } from "../../src/shared/engineJobs";

describe("isRgb", () => {
	test("takes three finite channels from 0 to 255", () => {
		expect( isRgb( [ 0, 127.5, 255 ] ) ).toBe( true );
		expect( isRgb( [ 0, 0 ] ) ).toBe( false );
		expect( isRgb( [ 0, 0, 256 ] ) ).toBe( false );
		expect( isRgb( [ -1, 0, 0 ] ) ).toBe( false );
		expect( isRgb( [ 0, Number.NaN, 0 ] ) ).toBe( false );
		expect( isRgb( [ "0", 0, 0 ] ) ).toBe( false );
		expect( isRgb( { 0: 0, 1: 0, 2: 0, length: 3 } ) ).toBe( false );
	});
});

describe("isRgbList", () => {
	test("caps the list at the engine's capacity", () => {
		const black = [ 0, 0, 0 ];
		expect( isRgbList( [] ) ).toBe( true );
		expect( isRgbList( Array.from( { length: maxEngineColors }, () => black ) ) ).toBe( true );
		expect( isRgbList( Array.from( { length: maxEngineColors + 1 }, () => black ) ) ).toBe(
			false
		);
		expect( isRgbList( [ black, [ 0, 0, 300 ] ] ) ).toBe( false );
		expect( isRgbList( "red" ) ).toBe( false );
	});
});

describe("errorText", () => {
	test("reads errors and anything else thrown", () => {
		expect( errorText( new Error( "No engine host connected" ) ) ).toBe(
			"No engine host connected"
		);
		expect( errorText( "gone" ) ).toBe( "gone" );
	});
});
