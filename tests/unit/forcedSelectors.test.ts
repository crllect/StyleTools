import { describe, expect, test } from "bun:test";
import { forcedSelectorOf, negatesForcedState, withNegatedStatesForced, withNegatedStatesPinned } from "../../src/core/capture/states/forcedSelectors";

const marker = ( flag: string ) => `[data-st-force~="${flag}"]`;

describe("forcedSelectorOf", () => {
	test("every forced pseudo-class becomes its marker", () => {
		expect( forcedSelectorOf( ".a:hover .b:focus-visible" ) ).toBe(
			`.a${marker( "hover" )} .b${marker( "focus-visible" )}`
		);
	});

	test(":focus-within and :focus stay apart", () => {
		expect( forcedSelectorOf( ".a:focus-within:focus" ) ).toBe(
			`.a${marker( "focus-within" )}${marker( "focus" )}`
		);
	});

	test("only the given flags are rewritten", () => {
		expect( forcedSelectorOf( ".a:hover:active", new Set( [ "active" ] ) ) ).toBe(
			`.a:hover${marker( "active" )}`
		);
	});

	test("longer names that only start like a state are left alone", () => {
		expect( forcedSelectorOf( ".a:hover-ish" ) ).toBe( ".a:hover-ish" );
	});
});

describe("withNegatedStatesForced", () => {
	const hover = new Set( [ "hover" ] as const );

	test("a negated state tests the marker", () => {
		expect( withNegatedStatesForced( ".neg:not(:hover)", hover ) ).toBe(
			`.neg:not(${marker( "hover" )})`
		);
	});

	test("a state outside the negation stays real", () => {
		expect(
			withNegatedStatesForced( ".a:hover:not(:focus)", new Set( [ "hover", "focus" ] ) )
		)
			.toBe( `.a:hover:not(${marker( "focus" )})` );
	});

	test("a negated state that isn't forced stays real", () => {
		expect( withNegatedStatesForced( ".a:not(:focus)", hover ) ).toBe( ".a:not(:focus)" );
	});

	test("every negation in the selector is handled, lists and nesting included", () => {
		expect(
			withNegatedStatesForced(
				".a:not(.b, :hover) .c:not(:is(.d:active, .e))",
				new Set( [ "hover", "active" ] )
			)
		)
			.toBe( `.a:not(.b, ${marker( "hover" )}) .c:not(:is(.d${marker( "active" )}, .e))` );
	});

	test("parentheses inside quotes don't end the negation", () => {
		expect( withNegatedStatesForced( ".a:not([title=\")\"]:hover)", hover ) ).toBe(
			`.a:not([title=")"]${marker( "hover" )})`
		);
	});

	test("nested rules keep their relative selector", () => {
		expect(
			withNegatedStatesForced( "&:not(:focus-visible)", new Set( [ "focus-visible" ] ) )
		)
			.toBe( `&:not(${marker( "focus-visible" )})` );
	});

	test("an unclosed negation is left as it is", () => {
		expect( withNegatedStatesForced( ".a:not(:hover", hover ) ).toBe( ".a:not(:hover" );
	});
});

describe("negatesForcedState", () => {
	test("finds negated forced states only", () => {
		expect( negatesForcedState( ".a:not(:hover)" ) ).toBe( true );
		expect( negatesForcedState( ".a:not(.b) :not(:active)" ) ).toBe( true );
		expect( negatesForcedState( ".a:hover" ) ).toBe( false );
		expect( negatesForcedState( ".a:not(.b)" ) ).toBe( false );
		expect( negatesForcedState( ".a:not(:disabled)" ) ).toBe( false );
	});
});

describe("withNegatedStatesPinned", () => {
	const either = ( flag: string ) => `:is(:${flag}, ${marker( flag )})`;

	test("a negated state also stops matching where the state is pinned", () => {
		expect( withNegatedStatesPinned( ".menu:not(:hover) .item" ) ).toBe(
			`.menu:not(${either( "hover" )}) .item`
		);
	});

	test("every forced state inside a negation is covered, focus variants kept apart", () => {
		expect( withNegatedStatesPinned( ".a:not(:focus-visible, :focus):not(:active)" ) ).toBe(
			`.a:not(${either( "focus-visible" )}, ${either( "focus" )}):not(${either( "active" )})`
		);
	});

	test("a selector that is already pinned is left alone", () => {
		const pinned = withNegatedStatesPinned( ".menu:not(:hover) .item" );
		expect( withNegatedStatesPinned( pinned ) ).toBe( pinned );
	});

	test("states outside a negation and selectors without one stay as they are", () => {
		expect( withNegatedStatesPinned( ".a:hover:not(.b)" ) ).toBe( ".a:hover:not(.b)" );
		expect( withNegatedStatesPinned( ".a:not(:disabled)" ) ).toBe( ".a:not(:disabled)" );
	});

	test("rewriting a pinned selector again changes nothing", () => {
		const once = withNegatedStatesPinned( ".a:not(:hover):not(:focus) .b" );
		expect( once ).toBe(
			`.a:not(${either( "hover" )}):not(${either( "focus" )}) .b`
		);
		expect( withNegatedStatesPinned( once ) ).toBe( once );
	});

	test("a capture rewrite still forces a pinned selector and the pin stays after it", () => {
		const pinned = withNegatedStatesPinned( ".menu:not(:hover) .item" );
		expect( withNegatedStatesForced( pinned, new Set( [ "hover" ] ) ) ).toBe(
			`.menu:not(:is(${marker( "hover" )}, ${marker( "hover" )})) .item`
		);
		expect( negatesForcedState( pinned ) ).toBe( true );
	});

	test("nested negations and lists each rewrite once", () => {
		expect(
			withNegatedStatesPinned( ".a:not(:is(.b:active, :hover)):not([title=\")\"]:focus)" )
		)
			.toBe(
				`.a:not(:is(.b${either( "active" )}, ${either( "hover" )})):not([title=")"]${
					either( "focus" )
				})`
			);
	});
});
