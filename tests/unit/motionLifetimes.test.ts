import { describe, expect, test } from "bun:test";
import { lifetimeStopsOf, motionStylesOf } from "../../src/core/capture/motion/motionKeyframes";
import { createLoopWatch } from "../../src/core/capture/motion/motionRecording";

describe("lifetimeStopsOf", () => {
	test("an item added and removed during a loop is hidden outside its life", () => {
		expect(
			lifetimeStopsOf( { spans: [ { bornAt: 300, diedAt: 900 } ], display: "flex" }, 1200 )
		)
			.toEqual( [
				{ time: 0, display: "none" },
				{ time: 300, display: "flex" },
				{ time: 900, display: "none" },
				{ time: 1200, display: "none" }
			] );
	});

	test("an element that was there from the start and then removed shows from 0", () => {
		expect(
			lifetimeStopsOf( { spans: [ { bornAt: 0, diedAt: 500 } ], display: "block" }, 1000 )
		)
			.toEqual( [
				{ time: 0, display: "block" },
				{ time: 500, display: "none" },
				{ time: 1000, display: "none" }
			] );
	});

	test("an element added and kept stays shown to the end", () => {
		expect(
			lifetimeStopsOf( { spans: [ { bornAt: 400, diedAt: null } ], display: "block" }, 800 )
		)
			.toEqual( [
				{ time: 0, display: "none" },
				{ time: 400, display: "block" },
				{ time: 800, display: "block" }
			] );
	});

	test("a node put back after being removed gets a second span", () => {
		expect(
			lifetimeStopsOf( {
				spans: [ { bornAt: 0, diedAt: 200 }, { bornAt: 600, diedAt: null } ],
				display: "block"
			}, 1000 )
		)
			.toEqual( [
				{ time: 0, display: "block" },
				{ time: 200, display: "none" },
				{ time: 600, display: "block" },
				{ time: 1000, display: "block" }
			] );
	});
});

describe("motionStylesOf with lifetimes", () => {
	const born = { name: "born" } as unknown as Element;
	const follower = { name: "follower" } as unknown as Element;
	const recording = {
		root: follower,
		duration: 1200,
		loops: true,
		tracks: new Map( [
			[
				follower,
				new Map( [ [ "translate", [ { time: 0, value: "0px 0px" }, {
					time: 1200,
					value: "4px 2px"
				} ] ] ] )
			]
		] ),
		lifetimes: new Map( [ [ born, {
			spans: [ { bornAt: 300, diedAt: 900 } ],
			display: "block"
		} ] ] ),
		ghosts: [],
		snapshots: new Map(),
		pointerFrames: new Map()
	};

	test("an element that only comes and goes still gets a stepped display animation", () => {
		const styles = motionStylesOf( recording, new Set( [ born, follower ] ), "list" );
		expect( styles.classOf.has( born ) ).toBe( true );
		expect( styles.keyframesCss ).toContain(
			"25% {\n\t\tdisplay: block;\n\t\tanimation-timing-function: step-end;"
		);
		expect( styles.keyframesCss ).toContain( "75% {\n\t\tdisplay: none;" );
	});

	test("a property a pointer script drives gets no keyframes", () => {
		const styles = motionStylesOf(
			recording,
			new Set( [ born, follower ] ),
			"list",
			new Map( [ [ follower, new Set( [ "translate" ] ) ] ] )
		);
		expect( styles.classOf.has( follower ) ).toBe( false );
		expect( styles.keyframesCss ).not.toContain( "translate" );
	});
});

type Phase = { until: number; isAtStart: boolean };

const loopOf = ( phases: Phase[], frameMs = 16, hasBirth = false ) => {
	const watch = createLoopWatch();
	let hasLeft = false;
	for ( let time = frameMs; time <= ( phases.at( -1 )?.until ?? 0 ); time += frameMs ) {
		const isAtStart = phases.find( ( phase ) => time < phase.until )?.isAtStart ?? true;
		hasLeft ||= !isAtStart;
		const duration = watch.note( time, hasLeft, isAtStart, hasBirth );
		if ( duration !== null ) return duration;
	}
	return watch.pending();
};

describe("createLoopWatch", () => {
	test("motion that leaves the start at once loops when it first comes back", () => {
		expect( loopOf( [ { until: 32, isAtStart: true }, { until: 800, isAtStart: false }, {
			until: 2000,
			isAtStart: true
		} ] ) )
			.toBe( 800 );
	});

	test("a recording that starts inside a still stretch waits for that stretch to end again", () => {
		const duration = loopOf( [
			{ until: 324, isAtStart: true },
			{ until: 924, isAtStart: false },
			{ until: 1524, isAtStart: true },
			{ until: 2124, isAtStart: false }
		] ) ?? 0;
		expect( Math.abs( duration - 1200 ) ).toBeLessThanOrEqual( 16 );
	});

	test("a still stretch shorter than the one at the start is not the loop", () => {
		const duration = loopOf( [
			{ until: 300, isAtStart: true },
			{ until: 600, isAtStart: false },
			{ until: 700, isAtStart: true },
			{ until: 1500, isAtStart: false },
			{ until: 1900, isAtStart: true },
			{ until: 2400, isAtStart: false }
		] ) ?? 0;
		expect( Math.abs( duration - 1600 ) ).toBeLessThanOrEqual( 16 );
	});

	test("motion that comes back and stays still loops where it came back", () => {
		const duration = loopOf( [
			{ until: 300, isAtStart: true },
			{ until: 900, isAtStart: false },
			{ until: 3000, isAtStart: true }
		] ) ?? 0;
		expect( Math.abs( duration - 900 ) ).toBeLessThanOrEqual( 16 );
	});

	test("an element born after the start is not closed at its removal", () => {
		const duration = loopOf(
			[
				{ until: 650, isAtStart: false },
				{ until: 1250, isAtStart: true },
				{ until: 1850, isAtStart: false },
				{ until: 2450, isAtStart: true },
				{ until: 3050, isAtStart: false },
				{ until: 3650, isAtStart: true },
				{ until: 4250, isAtStart: false }
			],
			16,
			true
		) ?? 0;
		expect( Math.abs( duration - 1200 ) ).toBeLessThanOrEqual( 16 );
	});

	test("without the birth the same phases close at the first plateau", () => {
		const duration = loopOf( [
			{ until: 650, isAtStart: false },
			{ until: 1250, isAtStart: true },
			{ until: 1850, isAtStart: false },
			{ until: 2450, isAtStart: true }
		] ) ?? 0;
		expect( Math.abs( duration - 650 ) ).toBeLessThanOrEqual( 16 );
	});
});
