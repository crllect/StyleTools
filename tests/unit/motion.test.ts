import { describe, expect, test } from "bun:test";
import { fitEasing } from "../../src/core/capture/motion/easingFit";
import { motionStylesOf } from "../../src/core/capture/motion/motionKeyframes";
import type { MotionSample } from "../../src/core/capture/motion/motionRecording";
import { mappedPosition } from "../../src/core/capture/motion/motionSources";

const curvePoints = ( curve: ( at: number ) => number ) =>
	Array.from(
		{ length: 31 },
		( _, index ) => ( { at: index / 30, progress: curve( index / 30 ) } )
	);

describe("fitEasing", () => {
	test("finds linear motion", () => {
		const fit = fitEasing( curvePoints( ( at ) => at ) );
		expect( fit.easing ).toBe( "linear" );
		expect( fit.error ).toBeLessThan( 0.01 );
	});

	test("fits an ease-out curve closely", () => {
		const fit = fitEasing( curvePoints( ( at ) => 1 - ( 1 - at ) ** 3 ) );
		expect( fit.error ).toBeLessThan( 0.03 );
	});
});

describe("motionStylesOf", () => {
	const element = {} as Element;
	const track = ( values: [ number, string ][] ): MotionSample[] =>
		values.map( ( [ time, value ] ) => ( { time, value } ) );

	test("writes one eased move as two stops", () => {
		const samples = track(
			Array.from(
				{ length: 21 },
				( _, index ) => [ index * 50, String( 1 - ( 1 - index / 20 ) ** 3 ) ]
			)
		);
		const styles = motionStylesOf(
			{
				root: element,
				duration: 1000,
				loops: true,
				tracks: new Map( [ [ element, new Map( [ [ "opacity", samples ] ] ) ] ] ),
				lifetimes: new Map(),
				ghosts: [],
				snapshots: new Map(),
				pointerFrames: new Map()
			},
			new Set( [ element ] ),
			"hero"
		);
		const stops = styles.keyframesCss.match( /\d+(\.\d+)?% \{/g ) ?? [];
		expect( stops.length ).toBeLessThanOrEqual( 3 );
		expect( styles.keyframesCss ).toContain( "animation-timing-function" );
		expect( styles.rules[0]?.declarations[0] ).toMatch(
			/^animation: hero-opacity-1 1s linear infinite;$/
		);
	});

	test("holds a value until it jumps", () => {
		const samples = track( [ [ 0, "block" ], [ 480, "block" ], [ 500, "none" ], [
			1000,
			"none"
		] ] );
		const styles = motionStylesOf(
			{
				root: element,
				duration: 1000,
				loops: false,
				tracks: new Map( [ [ element, new Map( [ [ "display", samples ] ] ) ] ] ),
				lifetimes: new Map(),
				ghosts: [],
				snapshots: new Map(),
				pointerFrames: new Map()
			},
			new Set( [ element ] ),
			"hero"
		);
		expect( styles.keyframesCss ).toContain( "48% {\n\t\tdisplay: block;" );
		expect( styles.keyframesCss ).toContain( "50% {\n\t\tdisplay: none;" );
		expect( styles.rules[0]?.declarations[0] ).toContain( "linear both" );
	});
});

test("mappedPosition follows a source map back to the original line", () => {
	const map = { sources: [ "hero.ts" ], mappings: "AAAA,IAAI;AACA" };
	expect( mappedPosition( map, 1, 5 ) ).toEqual( { sourceIndex: 0, line: 0, column: 4 } );
	expect( mappedPosition( map, 2, 1 ) ).toEqual( { sourceIndex: 0, line: 1, column: 4 } );
});
