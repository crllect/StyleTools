import { describe, expect, test } from "bun:test";
import { barLeftCss, barSpanOf, barWidthCss, iterationShare, playheadLeftCss, playheadPlaceOf, playheadTimeOf, progressAtPointer, rowWindowOf, shortestWindowMs, spanOf } from "../../src/pages/app/views/motion/timelineScale";
import type { SvgFacts } from "../../src/tools/motion/svgMotion";
import { svgProgressOf, svgSeekMsOf } from "../../src/tools/motion/svgMotion";

type Timing = { delay: number; duration: number; iterations: number | null; currentTime: number };

const row = ( changes: Partial<Timing> ): Timing => ( {
	delay: 0,
	duration: 1000,
	iterations: 1,
	currentTime: 0,
	...changes
} );

const twoSeconds = row( { duration: 2000 } );
const fourteenSeconds = row( { duration: 7000, iterations: 2 } );
const loop = row( { duration: 500, iterations: null, currentTime: 1300 } );
const stream = row( { duration: 0, iterations: 1, currentTime: 45_000 } );

describe("rowWindowOf", () => {
	test("is each row's own delay plus its full run, so equal rows draw equal bars", () => {
		expect( rowWindowOf( twoSeconds ) ).toBe( 2000 );
		expect( rowWindowOf( fourteenSeconds ) ).toBe( 14_000 );
		expect( rowWindowOf( row( { delay: 3000, duration: 2000, iterations: 3 } ) ) ).toBe( 9000 );
	});

	test("a loop that never ends counts one iteration, even a short one", () => {
		expect( rowWindowOf( loop ) ).toBe( 500 );
		expect( rowWindowOf( row( { duration: 2500, iterations: null } ) ) ).toBe( 2500 );
	});

	test("an open-ended row follows how long it ran", () => {
		expect( rowWindowOf( stream ) ).toBe( 45_000 );
		expect( rowWindowOf( row( { duration: 0, currentTime: 10 } ) ) ).toBe( shortestWindowMs );
	});
});

describe("bars", () => {
	test("span the active duration from the delay", () => {
		expect( spanOf( fourteenSeconds ) ).toBe( 14_000 );
		expect( barSpanOf( row( { delay: 500, duration: 2000 } ), 14_000 ) ).toEqual( {
			start: 500,
			length: 2000
		} );
	});

	test("an open-ended bar runs to the end of the window", () => {
		expect( barSpanOf( row( { delay: 1000, duration: 0 } ), 4000 ) ).toEqual( {
			start: 1000,
			length: 3000
		} );
	});

	test("place and size as window percentages with a minimum width", () => {
		const span = barSpanOf( twoSeconds, 14_000 );
		expect( barLeftCss( span, 14_000 ) ).toBe( "min(0%, 100% - var(--timeline-bar-min))" );
		expect( barWidthCss( span, 14_000 ) ).toBe( "max(14.2857%, var(--timeline-bar-min))" );
		expect( barWidthCss( barSpanOf( fourteenSeconds, 14_000 ), 14_000 ) ).toBe(
			"max(100%, var(--timeline-bar-min))"
		);
	});

	test("mark each iteration", () => {
		expect( iterationShare( fourteenSeconds ) ).toBe( 0.5 );
		expect( iterationShare( loop ) ).toBe( 1 );
		expect( iterationShare( twoSeconds ) ).toBe( 1 );
	});
});

describe("playhead", () => {
	test("wraps a loop into its first iteration", () => {
		expect( playheadTimeOf( loop ) ).toBe( 300 );
		expect(
			playheadTimeOf(
				row( { delay: 200, duration: 500, iterations: null, currentTime: 1300 } )
			)
		)
			.toBe( 300 );
	});

	test("sits inside the bar once the delay is over", () => {
		expect( playheadPlaceOf( loop, 14_000, null ) ).toEqual( { kind: "inBar", progress: 0.6 } );
		expect( playheadPlaceOf( row( { duration: 2000, currentTime: 5000 } ), 14_000, null ) )
			.toEqual( { kind: "inBar", progress: 1 } );
	});

	test("sits on the window during the delay", () => {
		expect( playheadPlaceOf( row( { delay: 4000, currentTime: 1000 } ), 8000, null ) ).toEqual(
			{
				kind: "beforeBar",
				at: 0.125
			}
		);
	});

	test("follows a held scrub", () => {
		expect( playheadPlaceOf( loop, 14_000, 0.25 ) ).toEqual( {
			kind: "inBar",
			progress: 0.25
		} );
	});

	test("is placed along the drawn bar, so a minimum-width bar still lines up", () => {
		const span = barSpanOf( twoSeconds, 14_000 );
		expect( playheadLeftCss( { kind: "inBar", progress: 0.5 }, span, 14_000 ) ).toBe(
			"clamp(0%, min(0%, 100% - var(--timeline-bar-min)) + max(14.2857%, var(--timeline-bar-min)) * 0.5, 100%)"
		);
		expect( playheadLeftCss( { kind: "beforeBar", at: 1.5 }, span, 14_000 ) ).toBe( "100%" );
	});
});

describe("progressAtPointer", () => {
	test("reads the pointer against the drawn bar", () => {
		const bar = { left: 100, width: 200 };
		expect( progressAtPointer( 200, bar ) ).toBe( 0.5 );
		expect( progressAtPointer( 50, bar ) ).toBe( 0 );
		expect( progressAtPointer( 400, bar ) ).toBe( 1 );
		expect( progressAtPointer( 120, { left: 100, width: 0 } ) ).toBe( 0 );
	});
});

describe("SVG scrub window", () => {
	const facts = ( changes: Partial<SvgFacts> ): SvgFacts => ( {
		name: "r",
		count: 1,
		duration: 1000,
		delay: 0,
		iterations: null,
		...changes
	} );

	test("a loop scrubs its first iteration", () => {
		expect( svgSeekMsOf( facts( {} ), 0.5 ) ).toBe( 500 );
		expect( svgProgressOf( facts( {} ), 5250 ) ).toBe( 0.25 );
	});

	test("a finite repeat scrubs every iteration from its begin", () => {
		const repeated = facts( { delay: 500, iterations: 3 } );
		expect( svgSeekMsOf( repeated, 0.5 ) ).toBe( 2000 );
		expect( svgProgressOf( repeated, 2000 ) ).toBe( 0.5 );
		expect( svgProgressOf( repeated, 100 ) ).toBe( 0 );
		expect( svgProgressOf( repeated, 9000 ) ).toBe( 1 );
	});

	test("a delayed loop counts from its begin", () => {
		expect( svgProgressOf( facts( { delay: 200 } ), 1450 ) ).toBe( 0.25 );
		expect( svgSeekMsOf( facts( { delay: 200 } ), 0.5 ) ).toBe( 700 );
	});
});
