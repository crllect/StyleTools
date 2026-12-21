import { describe, expect, test } from "bun:test";
import { displayEntryName, displayTitleOf } from "../../src/library/model";

describe("displayTitleOf", () => {
	test("keeps a real title", () => {
		expect( displayTitleOf( "mdn - Google Search" ) ).toBe( "mdn - Google Search" );
	});

	test("drops a title that is a URL", () => {
		expect( displayTitleOf( "https://www.google.com/search?q=mdn" ) ).toBe( "" );
		expect( displayTitleOf( "http://127.0.0.1:5173/" ) ).toBe( "" );
	});

	test("drops an empty title", () => {
		expect( displayTitleOf( "   " ) ).toBe( "" );
	});
});

describe("displayEntryName", () => {
	test("replaces a URL title after the kind", () => {
		expect( displayEntryName( "Page - https://www.google.com/search?q=mdn" ) ).toBe(
			"Page - www.google.com"
		);
	});

	test("keeps ordinary names", () => {
		expect( displayEntryName( "Page - Example Domain" ) ).toBe( "Page - Example Domain" );
		expect( displayEntryName( "Button" ) ).toBe( "Button" );
	});
});
