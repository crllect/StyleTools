import { describe, expect, test } from "bun:test";
import { animatedCustomPropertiesOf, customPropertiesAnimatedIn, listOf, millisecondsOf, splitVariableValues, variablesUsedIn } from "../../src/core/capture/motion/animations";
import type { CaptureAnimation } from "../../src/shared/capture/captureAnimations";
import { animationTitleOf } from "../../src/shared/capture/captureAnimations";

const fakeElement = ( name: string ) => ( { name } ) as unknown as Element;

const animation = ( overrides: Partial<CaptureAnimation> ): CaptureAnimation => ( {
	name: "spin",
	className: "card",
	duration: 1200,
	delay: 0,
	iterations: null,
	easing: "linear",
	easingSamples: [],
	keyframes: "",
	...overrides
} );

describe("listOf", () => {
	test("splits a comma list but not inside functions", () => {
		expect( listOf( "spin 1s, fade 2s cubic-bezier(0.2, 0, 0, 1)" ) ).toEqual( [
			"spin 1s",
			"fade 2s cubic-bezier(0.2, 0, 0, 1)"
		] );
		expect( listOf( undefined ) ).toEqual( [] );
	});
});

describe("millisecondsOf", () => {
	test("reads seconds and milliseconds", () => {
		expect( millisecondsOf( "1.5s" ) ).toBe( 1500 );
		expect( millisecondsOf( "250ms" ) ).toBe( 250 );
		expect( millisecondsOf( "auto" ) ).toBe( 0 );
	});
});

describe("keyframe variables", () => {
	const keyframes =
		"@keyframes open { 0% { height: 0; } 100% { height: var(--h, 10px); --angle: 360deg; } }";

	test("finds the variables a keyframe reads", () => {
		expect( variablesUsedIn( keyframes ) ).toEqual( [ "--h" ] );
	});

	test("finds the custom properties a keyframe animates", () => {
		expect( customPropertiesAnimatedIn( keyframes ) ).toEqual( [ "--angle" ] );
	});

	test("adds custom properties named in transitions", () => {
		expect( [ ...animatedCustomPropertiesOf( [ keyframes ], [ "--glow, opacity", "all" ] ) ] )
			.toEqual( [ "--angle", "--glow" ] );
	});
});

describe("splitVariableValues", () => {
	test("one value for every holder goes to the root", () => {
		const split = splitVariableValues(
			new Map( [ [ "--h", [
				{ element: fakeElement( "a" ), value: "40px" },
				{ element: fakeElement( "b" ), value: "40px" }
			] ] ] )
		);
		expect( split.rootVariables ).toEqual( [ "--h: 40px;" ] );
		expect( split.elementVariables.size ).toBe( 0 );
	});

	test("different values stay on their elements", () => {
		const first = fakeElement( "a" );
		const second = fakeElement( "b" );
		const split = splitVariableValues(
			new Map( [ [ "--h", [
				{ element: first, value: "40px" },
				{ element: second, value: "80px" },
				{ element: second, value: "90px" }
			] ] ] )
		);
		expect( split.rootVariables ).toEqual( [] );
		expect( split.elementVariables.get( first ) ).toEqual( [ "--h: 40px" ] );
		expect( split.elementVariables.get( second ) ).toEqual( [ "--h: 80px" ] );
	});
});

describe("animationTitleOf", () => {
	test("names the timing in seconds", () => {
		expect( animationTitleOf( animation( {} ) ) ).toBe( "spin - 1.2s infinite" );
		expect( animationTitleOf( animation( { iterations: 1, duration: 300 } ) ) ).toBe(
			"spin - 0.3s"
		);
		expect( animationTitleOf( animation( { iterations: 3, delay: 500 } ) ) ).toBe(
			"spin - 1.2s 3 times after 0.5s"
		);
	});
});
