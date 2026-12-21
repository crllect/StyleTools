import { describe, expect, test } from "bun:test";
import { loosenSelector } from "../../src/core/selectors/selectorParsing";

describe("loosenSelector", () => {
	test.each(
		[
			[ ".btn:hover", ".btn:is(*)" ],
			[ "a :hover", "a :is(*)" ],
			[ ".card:hover .label", ".card:is(*) .label" ],
			[ ".field:focus-visible", ".field:is(*)" ],
			[ ".field:focus-within", ".field:is(*)" ],
			[ ".a::before", ".a:is(*)" ],
			[ ".a:hover::after", ".a:is(*):is(*)" ],
			[ "input:user-invalid", "input:is(*)" ],
			[ "input:invalid", "input:is(*)" ],
			[ "input:valid", "input:is(*)" ],
			[ "input:indeterminate", "input:is(*)" ],
			[ "details:open", "details:is(*)" ],
			[ "[popover]:popover-open", "[popover]:is(*)" ],
			[ "button:enabled", "button:is(*)" ],
			[ "a:link", "a:link" ],
			[ "a:any-link", "a:any-link" ],
			[ ".a", ".a" ],
			[ ".a:not(.b)", ".a:not(.b)" ],
			[ ".a:first-child", ".a:first-child" ]
		]
	)( "%s", ( selector, expected ) => {
		expect( loosenSelector( selector ) ).toBe( expected );
	} );

	test("a negated state can no longer exclude anything", () => {
		expect( loosenSelector( ".a:not(:hover)" ) ).toBe( ".a:not(:not(*))" );
	});

	test("a negated list keeps its other parts", () => {
		expect( loosenSelector( ".a:not(:hover, .x)" ) ).toBe( ".a:not(:not(*), .x)" );
	});

	test("a double negation turns back to always matching", () => {
		expect( loosenSelector( ".a:not(:not(:focus))" ) ).toBe( ".a:not(:not(:is(*)))" );
	});

	test("text after a negation is loosened too", () => {
		expect( loosenSelector( ".a:not(.b):hover .c:active" ) ).toBe(
			".a:not(.b):is(*) .c:is(*)"
		);
	});

	test("a negation inside :is keeps its polarity", () => {
		expect( loosenSelector( ":is(.a:not(:checked)) .b" ) ).toBe( ":is(.a:not(:not(*))) .b" );
	});

	test("states inside :has stay always matching", () => {
		expect( loosenSelector( ".row:has(input:checked)" ) ).toBe( ".row:has(input:is(*))" );
	});
});
