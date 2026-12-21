import { describe, expect, test } from "bun:test";
import type { Containment } from "../../src/core/capture/motion/motionKeyframes";
import { changeTimesOf, followsDisplayChanges, motionStylesOf, sizeTracksFollowingChildren } from "../../src/core/capture/motion/motionKeyframes";
import type { MotionRecording, MotionSample } from "../../src/core/capture/motion/motionRecording";

const track = ( values: [ number, string ][] ): MotionSample[] =>
	values.map( ( [ time, value ] ) => ( { time, value } ) );

const list = { name: "list" } as unknown as Element;
const item = { name: "item" } as unknown as Element;
const isInside: Containment = ( ancestor, element ) => ancestor === list && element === item;

const steppedHeight = track( [ [ 0, "40px" ], [ 483, "40px" ], [ 500, "60px" ], [ 983, "60px" ], [
	1000,
	"40px"
] ] );

const recordingWith = (
	height: MotionSample[],
	itemTracks: Map<string, MotionSample[]>,
	lifetimes: MotionRecording["lifetimes"] = new Map()
): MotionRecording => ( {
	root: list,
	duration: 1000,
	loops: true,
	tracks: new Map( [ [ list, new Map( [ [ "height", height ] ] ) ], [ item, itemTracks ] ] ),
	lifetimes,
	ghosts: [],
	snapshots: new Map(),
	pointerFrames: new Map()
} );

describe("changeTimesOf", () => {
	test("lists the times a value changes, not the held ones", () => {
		expect( changeTimesOf( steppedHeight ) ).toEqual( [ 500, 1000 ] );
	});
});

describe("followsDisplayChanges", () => {
	test("jumps that land on display changes follow them", () => {
		expect( followsDisplayChanges( steppedHeight, [ 500 ], 1000 ) ).toBe( true );
	});

	test("a smooth change does not", () => {
		const smooth = track( [ [ 0, "40px" ], [ 500, "40px" ], [ 516, "45px" ], [ 533, "52px" ], [
			550,
			"60px"
		] ] );
		expect( followsDisplayChanges( smooth, [ 500 ], 1000 ) ).toBe( false );
	});

	test("nothing follows when no child changes display", () => {
		expect( followsDisplayChanges( steppedHeight, [], 1000 ) ).toBe( false );
	});
});

describe("sizeTracksFollowingChildren", () => {
	test("a parent that grows only when a child appears loses its height track", () => {
		const recording = recordingWith(
			steppedHeight,
			new Map( [ [
				"display",
				track( [ [ 0, "none" ], [ 483, "none" ], [ 500, "block" ], [
					1000,
					"none"
				] ] )
			] ] )
		);
		expect( sizeTracksFollowingChildren( recording, isInside ).get( list ) ).toEqual(
			new Set( [ "height" ] )
		);
		const styles = motionStylesOf(
			recording,
			new Set( [ list, item ] ),
			"list",
			new Map(),
			isInside
		);
		expect( styles.keyframesCss ).not.toContain( "height" );
		expect( styles.keyframesCss ).toContain( "display: block;" );
		expect( styles.classOf.has( list ) ).toBe( false );
	});

	test("a child that comes and goes from the DOM counts too", () => {
		const recording = recordingWith(
			steppedHeight,
			new Map(),
			new Map( [ [ item, { spans: [ { bornAt: 500, diedAt: null } ], display: "block" } ] ] )
		);
		expect( sizeTracksFollowingChildren( recording, isInside ).has( list ) ).toBe( true );
	});

	test("a parent with its own height transition keeps its track", () => {
		const transition = track(
			Array.from( { length: 12 }, ( _, index ): [ number, string ] => [
				500 + index * 16,
				`${40 + index * 2}px`
			] )
		);
		const recording = recordingWith(
			[ { time: 0, value: "40px" }, ...transition ],
			new Map( [ [ "display", track( [ [ 0, "none" ], [ 500, "block" ] ] ) ] ] )
		);
		expect( sizeTracksFollowingChildren( recording, isInside ).has( list ) ).toBe( false );
		const styles = motionStylesOf(
			recording,
			new Set( [ list, item ] ),
			"list",
			new Map(),
			isInside
		);
		expect( styles.keyframesCss ).toContain( "height" );
	});
});
