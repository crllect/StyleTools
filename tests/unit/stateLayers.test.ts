import { describe, expect, test } from "bun:test";
import type { StyleRule } from "../../src/shared/capture/components";
import { effectiveStateOf, layeredStatesOf, statesByStyle } from "../../src/shared/capture/components";

const rule = (
	state: StyleRule["state"],
	declarations: string[],
	className = "button"
): StyleRule => ( {
	state,
	className,
	pseudoElement: "",
	declarations
} );

describe("layeredStatesOf", () => {
	test("Pressed builds on Hover", () => {
		expect( layeredStatesOf( "pressed" ) ).toEqual( [ "hover", "pressed" ] );
	});

	test("other states stand alone", () => {
		expect( layeredStatesOf( "hover" ) ).toEqual( [ "hover" ] );
		expect( layeredStatesOf( "focus" ) ).toEqual( [ "focus" ] );
		expect( layeredStatesOf( "disabled" ) ).toEqual( [ "disabled" ] );
	});
});

describe("effectiveStateOf", () => {
	test("a Pressed rule overrides only the properties it sets", () => {
		const rules = [
			rule( "hover", [ "color: red;", "background-color: blue;" ] ),
			rule( "pressed", [ "background-color: navy;" ] )
		];
		expect( effectiveStateOf( rules, "pressed" ) ).toEqual( [
			[ "button", [ "background-color: navy;", "color: red;" ] ]
		] );
	});

	test("empty rules add nothing", () => {
		expect( effectiveStateOf( [ rule( "pressed", [] ) ], "pressed" ) ).toEqual( [] );
	});
});

describe("statesByStyle", () => {
	const options = { browserFocusRing: false };

	test("a Pressed state with no rules of its own still shows as Hover - Pressed", () => {
		const { statesWithStyles, equalStates } = statesByStyle(
			[ rule( "hover", [ "color: red;" ] ) ],
			options
		);
		expect( statesWithStyles ).toEqual( [ "default", "hover" ] );
		expect( equalStates ).toEqual( { hover: [ "pressed" ] } );
	});

	test("a Pressed state that adds a property gets its own tile", () => {
		const { statesWithStyles, equalStates } = statesByStyle(
			[ rule( "hover", [ "color: red;" ] ), rule( "pressed", [ "scale: 0.98;" ] ) ],
			options
		);
		expect( statesWithStyles ).toEqual( [ "default", "hover", "pressed" ] );
		expect( equalStates ).toEqual( {} );
	});

	test("declaration order does not split equal states", () => {
		const { equalStates } = statesByStyle(
			[
				rule( "hover", [ "color: red;", "opacity: 0.5;" ] ),
				rule( "focus", [ "opacity: 0.5;", "color: red;" ] )
			],
			options
		);
		expect( equalStates ).toEqual( { hover: [ "focus", "pressed" ] } );
	});
});
