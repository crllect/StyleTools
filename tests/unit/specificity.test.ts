import { describe, expect, test } from "bun:test";
import { compareSpecificity, specificityOf } from "../../src/core/selectors/specificity";

describe("specificityOf", () => {
	test.each(
		[
			[ "*", [ 0, 0, 0 ] ],
			[ "div", [ 0, 0, 1 ] ],
			[ ".card", [ 0, 1, 0 ] ],
			[ "#main", [ 1, 0, 0 ] ],
			[ "ul li.item > a:hover", [ 0, 2, 3 ] ],
			[ "a[href^=\"https:\"]", [ 0, 1, 1 ] ],
			[ "p::before", [ 0, 0, 2 ] ],
			[ "p:before", [ 0, 0, 2 ] ],
			[ ":root", [ 0, 1, 0 ] ],
			[ "html", [ 0, 0, 1 ] ],
			[ ":where(#a .b) .c", [ 0, 1, 0 ] ],
			[ ":is(#a, .b) .c", [ 1, 1, 0 ] ],
			[ ":not(.a, #b)", [ 1, 0, 0 ] ],
			[ ".a:has(> img)", [ 0, 1, 1 ] ],
			[ "li:nth-child(2n + 1)", [ 0, 1, 1 ] ],
			[ "li:nth-child(2n of .done)", [ 0, 2, 1 ] ],
			[ ":host", [ 0, 1, 0 ] ],
			[ ":host(.dark)", [ 0, 2, 0 ] ],
			[ "::slotted(span)", [ 0, 0, 2 ] ],
			[ ".hover\\:bg-blue-500:hover", [ 0, 2, 0 ] ],
			[ ".\\32 xl\\:p-4", [ 0, 1, 0 ] ],
			[ "svg|rect", [ 0, 0, 1 ] ],
			[ "[data-theme=\"a]b\"] .x", [ 0, 2, 0 ] ]
		] as const
	)( "%s", ( selector, expected ) => {
		expect( specificityOf( selector ) ).toEqual( [ ...expected ] );
	} );
});

describe("compareSpecificity", () => {
	test("ids beat any number of classes, classes beat tags", () => {
		expect( compareSpecificity( [ 1, 0, 0 ], [ 0, 20, 0 ] ) ).toBeGreaterThan( 0 );
		expect( compareSpecificity( [ 0, 1, 0 ], [ 0, 0, 30 ] ) ).toBeGreaterThan( 0 );
		expect( compareSpecificity( [ 0, 1, 1 ], [ 0, 1, 1 ] ) ).toBe( 0 );
		expect( compareSpecificity( [ 0, 0, 1 ], [ 0, 1, 0 ] ) ).toBeLessThan( 0 );
	});
});
