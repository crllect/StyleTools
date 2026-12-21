import { describe, expect, test } from "bun:test";
import { mergeColorScans } from "../../src/core/color/mergeColorScans";
import type { ColorScan } from "../../src/shared/color/colorScan";
import { isColorScan } from "../../src/shared/color/colorScan";
import { isFrameAnswer, isFrameCommand, isFrameQuery } from "../../src/shared/frames/frameQueries";
import { idleFrameState, isFrameState, needsFrameAgents } from "../../src/shared/frames/frames";
import type { MotionRow } from "../../src/shared/motion/motion";
import { isFrameMotionAction, isFrameMotionRow, isFrameReplayAction, isMotionAction, isRecordingSummary } from "../../src/shared/motion/motion";
import { isTracedCalls } from "../../src/shared/motion/motionSources";
import { mergeFontUses, mergeLayers } from "../../src/tools/page/pageScanMerge";

const scanOf = ( overrides: Partial<ColorScan> ): ColorScan => ( {
	colors: [],
	pairs: [],
	elements: 0,
	...overrides
} );

const row: MotionRow = {
	id: 3,
	frame: null,
	kind: "CSS animation",
	name: "slide",
	rawName: "slide",
	target: "div#box",
	delay: 0,
	duration: 2000,
	iterations: null,
	currentTime: 500,
	progress: 0.25,
	canScrub: true,
	members: 1
};

const box = { left: 0, top: 0, width: 10, height: 10 };
const boxModel = { margin: box, border: box, padding: box, content: box };

describe("mergeColorScans", () => {
	test("sums the uses of a color seen in several documents", () => {
		const merged = mergeColorScans( [
			scanOf( {
				colors: [ {
					hex: "#ff0000",
					rgb: [ 255, 0, 0 ],
					text: 4,
					background: 100,
					border: 0
				} ],
				elements: 10
			} ),
			scanOf( {
				colors: [
					{ hex: "#ff0000", rgb: [ 255, 0, 0 ], text: 1, background: 50, border: 2 },
					{ hex: "#00ff00", rgb: [ 0, 255, 0 ], text: 0, background: 20, border: 0 }
				],
				elements: 5
			} )
		] );
		expect( merged.elements ).toBe( 15 );
		expect( merged.colors ).toEqual( [
			{ hex: "#ff0000", rgb: [ 255, 0, 0 ], text: 5, background: 150, border: 2 },
			{ hex: "#00ff00", rgb: [ 0, 255, 0 ], text: 0, background: 20, border: 0 }
		] );
	});

	test("joins text pairs by text and background and keeps the first sample", () => {
		const pair = { text: "#000000", background: "#ffffff", characters: 10, sample: "Top" };
		const merged = mergeColorScans( [
			scanOf( { pairs: [ pair ] } ),
			scanOf( { pairs: [ { ...pair, characters: 6, sample: "Frame" } ] } )
		] );
		expect( merged.pairs ).toEqual( [ { ...pair, characters: 16 } ] );
	});

	test("leaves its inputs untouched", () => {
		const use = {
			hex: "#123456",
			rgb: [ 18, 52, 86 ] as [ number, number, number ],
			text: 1,
			background: 1,
			border: 1
		};
		mergeColorScans( [ scanOf( { colors: [ use ] } ), scanOf( { colors: [ use ] } ) ] );
		expect( use.text ).toBe( 1 );
	});
});

describe("page scan merging", () => {
	test("fonts merge by family, weights join and a font missing anywhere is not loaded", () => {
		expect(
			mergeFontUses( [
				[ { family: "Inter", weights: [ "400" ], uses: 3, isLoaded: true } ],
				[
					{ family: "Inter", weights: [ "700", "400" ], uses: 5, isLoaded: false },
					{ family: "Mono", weights: [ "400" ], uses: 9, isLoaded: true }
				]
			] )
		)
			.toEqual( [
				{ family: "Mono", weights: [ "400" ], uses: 9, isLoaded: true },
				{ family: "Inter", weights: [ "400", "700" ], uses: 8, isLoaded: false }
			] );
	});

	test("layers from every document sort by z-index and keep the cap", () => {
		const merged = mergeLayers(
			[ [ { name: "top", zIndex: 5 }, { name: "low", zIndex: 1 } ], [ {
				name: "frame",
				zIndex: 9
			} ] ],
			2
		);
		expect( merged.map( ( { name } ) => name ) ).toEqual( [ "frame", "top" ] );
	});
});

describe("frame contracts", () => {
	test("motion actions from the panel name their frame", () => {
		expect( isMotionAction( { kind: "scrub", id: 1, frame: null, progress: 0.5 } ) ).toBe(
			true
		);
		expect( isMotionAction( { kind: "scrub", id: 1, frame: "token", progress: 0.5 } ) ).toBe(
			true
		);
		expect( isMotionAction( { kind: "scrub", id: 1, progress: 0.5 } ) ).toBe( false );
		expect( isMotionAction( { kind: "hover", id: null, frame: null } ) ).toBe( true );
		expect( isMotionAction( { kind: "select", id: 2, frame: 4 } ) ).toBe( false );
	});

	test("frames take only numbers for step, scrub and replay", () => {
		expect( isFrameMotionAction( { kind: "step", milliseconds: 16.67 } ) ).toBe( true );
		expect( isFrameMotionAction( { kind: "scrubAll", offset: 500 } ) ).toBe( true );
		expect( isFrameMotionAction( { kind: "scrubAll", offset: 1e9 } ) ).toBe( false );
		expect( isFrameMotionAction( { kind: "scrubReset" } ) ).toBe( true );
		expect( isFrameMotionAction( { kind: "rate", rate: 1 } ) ).toBe( false );
		expect( isFrameReplayAction( { position: 120, direction: 1, speed: 1, at: 1e12 } ) ).toBe(
			true
		);
		expect( isFrameReplayAction( { position: -1, direction: 1, speed: 1, at: 0 } ) ).toBe(
			false
		);
		expect( isFrameReplayAction( { position: 1, direction: 2, speed: 1, at: 0 } ) ).toBe(
			false
		);
		expect( isFrameCommand( { kind: "motion", action: { kind: "step", milliseconds: 16 } } ) )
			.toBe(
				true
			);
		expect(
			isFrameCommand( {
				kind: "replay",
				action: { position: 0, direction: 0, speed: 1, at: 1 }
			} )
		)
			.toBe( true );
		expect( isFrameCommand( { kind: "motion", action: { kind: "select", id: 1 } } ) ).toBe(
			false
		);
	});

	test("rows from a frame must not claim a frame of their own", () => {
		expect( isFrameMotionRow( row ) ).toBe( true );
		expect( isFrameMotionRow( { ...row, frame: { token: "x", label: "y" } } ) ).toBe( false );
		expect( isFrameMotionRow( { ...row, kind: "Gif" } ) ).toBe( false );
		expect( isFrameAnswer( "motionRows", "token", [ row ] ) ).toBe( true );
	});

	test("new frame queries check their shapes", () => {
		expect( isFrameQuery( { kind: "motionRows", within: null } ) ).toBe( true );
		expect( isFrameQuery( { kind: "motionRows", within: -1 } ) ).toBe( false );
		expect( isFrameQuery( { kind: "promote", selector: "div", direction: "parent" } ) ).toBe(
			true
		);
		expect( isFrameQuery( { kind: "promote", selector: "div", direction: "sideways" } ) ).toBe(
			false
		);
		expect( isFrameQuery( { kind: "stackAt", x: 1, y: Number.NaN } ) ).toBe( false );
		expect( isFrameQuery( { kind: "hideNode", selector: "a", hidden: true } ) ).toBe( true );
		expect(
			isFrameAnswer( "promote", "token", {
				selector: "div",
				label: "div",
				box: boxModel,
				from: boxModel
			} )
		)
			.toBe( true );
		expect( isFrameAnswer( "stackAt", "token", [ { id: 1, label: "div", depth: 3 } ] ) ).toBe(
			true
		);
		expect( isFrameAnswer( "stackAt", "token", [ { id: 1, label: "div" } ] ) ).toBe( false );
		expect(
			isFrameAnswer( "pageScan", "token", {
				layers: [ { id: 1, label: "5  div", zIndex: 5 } ],
				overflowing: [],
				fonts: [ { family: "Inter", weights: [ "400" ], uses: 2, isLoaded: true } ]
			} )
		)
			.toBe( true );
	});

	test("recording summaries and traced calls are validated", () => {
		expect(
			isRecordingSummary( { offset: 12, changes: 3, markers: [ { time: 40, kind: "key" } ] } )
		)
			.toBe( true );
		expect( isRecordingSummary( { offset: 12, changes: 3, markers: [ { time: "x" } ] } ) ).toBe(
			false
		);
		expect(
			isTracedCalls( [ { kind: "animate", stack: "at x (https://a/b.js:1:2)", count: 1 } ] )
		)
			.toBe( true );
		expect( isTracedCalls( [ { kind: "animate", stack: 3, count: 1 } ] ) ).toBe( false );
	});

	test("color scans from frames are validated", () => {
		expect(
			isColorScan( scanOf( {
				colors: [ {
					hex: "#ffffff",
					rgb: [ 255, 255, 255 ],
					text: 0,
					background: 1,
					border: 0
				} ]
			} ) )
		)
			.toBe( true );
		expect(
			isColorScan( scanOf( {
				colors: [ {
					hex: "white",
					rgb: [ 255, 255, 255 ],
					text: 0,
					background: 1,
					border: 0
				} ]
			} ) )
		)
			.toBe( false );
	});

	test("the frame state carries the recording phase", () => {
		expect( isFrameState( idleFrameState ) ).toBe( true );
		const recording = {
			...idleFrameState,
			recording: { phase: "recording", startedAt: 1e12, recordsCanvas: true }
		};
		expect( isFrameState( recording ) ).toBe( true );
		expect( needsFrameAgents( recording as typeof idleFrameState ) ).toBe( true );
		expect(
			isFrameState( {
				...idleFrameState,
				recording: { phase: "paused", startedAt: 0, recordsCanvas: true }
			} )
		)
			.toBe( false );
	});
});
