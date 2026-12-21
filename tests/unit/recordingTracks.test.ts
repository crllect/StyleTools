import { describe, expect, test } from "bun:test";
import { isMotionAction } from "../../src/shared/motion/motion";
import type { ImageSample, RecordingData } from "../../src/tools/motion/recording/recordingData";
import type { PlayerHost } from "../../src/tools/motion/recording/recordingPlayer";
import { createPlayer } from "../../src/tools/motion/recording/recordingPlayer";
import type { Sample } from "../../src/tools/motion/recording/recordingTracks";
import { bucketMarkers, latestAt, latestIndexAt, pushSample, valueAt } from "../../src/tools/motion/recording/recordingTracks";

const running = ( time: number, value: number | null ): Sample => ( {
	time,
	value,
	isRunning: true
} );

const filled = ( samples: Sample[] ) => {
	const track: Sample[] = [];
	samples.forEach( ( sample ) => pushSample( track, sample ) );
	return track;
};

describe("pushSample", () => {
	test("keeps a steady animation as two samples", () => {
		const track = filled(
			Array.from( { length: 600 }, ( _, index ) => running( index * 16.7, index * 16.7 ) )
		);
		expect( track ).toHaveLength( 2 );
		expect( track[0]?.time ).toBe( 0 );
		expect( track[1]?.time ).toBeCloseTo( 599 * 16.7 );
	});

	test("gives the same values as the full track", () => {
		const samples = Array.from(
			{ length: 120 },
			( _, index ) =>
				running( index * 16, index < 60 ? index * 16 : 960 + ( index - 60 ) * 8 )
		);
		const full: Sample[] = [ ...samples ];
		const compact = filled( samples );
		expect( compact.length ).toBeLessThan( 6 );
		for ( let time = 0; time <= 1900; time += 7 ) {
			expect( valueAt( compact, time )?.value ?? -1 ).toBeCloseTo(
				valueAt( full, time )?.value ?? -1,
				3
			);
		}
	});

	test("keeps a pause and a restart", () => {
		const track = filled( [
			running( 0, 0 ),
			running( 100, 100 ),
			{ time: 200, value: 100, isRunning: false },
			{ time: 300, value: 100, isRunning: false },
			{ time: 400, value: 100, isRunning: false },
			running( 500, 100 ),
			running( 600, 200 )
		] );
		expect( valueAt( track, 350 )?.value ).toBe( 100 );
		expect( valueAt( track, 350 )?.isRunning ).toBe( false );
		expect( valueAt( track, 550 )?.value ).toBe( 150 );
	});

	test("never merges across a wrap", () => {
		const track = filled( [
			running( 0, 900 ),
			running( 50, 950 ),
			running( 100, 0 ),
			running( 150, 50 )
		] );
		expect( track ).toHaveLength( 4 );
	});

	test("merges idle samples", () => {
		const track = filled( [ running( 0, null ), running( 10, null ), running( 20, null ) ] );
		expect( track ).toHaveLength( 2 );
	});
});

describe("latestAt", () => {
	const track = [ { time: 10 }, { time: 20 }, { time: 30 } ];

	test("finds the last entry at or before a time", () => {
		expect( latestAt( track, 25 )?.time ).toBe( 20 );
		expect( latestAt( track, 30 )?.time ).toBe( 30 );
		expect( latestAt( track, 99 )?.time ).toBe( 30 );
	});

	test("finds nothing before the first entry", () => {
		expect( latestAt( track, 5 ) ).toBeNull();
		expect( latestIndexAt( [], 5 ) ).toBe( -1 );
	});
});

describe("bucketMarkers", () => {
	test("keeps one marker of each kind per bucket", () => {
		const markers = Array.from( { length: 10_000 }, ( _, index ) => ( {
			time: index * 15,
			kind: index % 2 === 0 ? "key" : "pointer"
		} ) );
		const bucketed = bucketMarkers( markers, 150_000 );
		expect( bucketed.length ).toBeLessThanOrEqual( 800 );
		expect( bucketed.length ).toBeGreaterThan( 700 );
		expect( new Set( bucketed.map( ( marker ) => marker.kind ) ) ).toEqual(
			new Set( [ "key", "pointer" ] )
		);
		expect( bucketed.at( -1 )?.time ).toBeGreaterThan( 149_000 );
	});

	test("keeps sparse markers as they are", () => {
		const markers = [ { time: 100, kind: "key" }, { time: 9000, kind: "key" } ];
		expect( bucketMarkers( markers, 10_000 ) ).toEqual( markers );
	});
});

describe("replaySeek", () => {
	test("accepts any position past two minutes", () => {
		expect( isMotionAction( { kind: "replaySeek", time: 140_000 } ) ).toBe( true );
		expect( isMotionAction( { kind: "replaySeek", time: -1 } ) ).toBe( false );
		expect( isMotionAction( { kind: "replaySeek", time: Number.NaN } ) ).toBe( false );
	});
});

const fakeImage = ( visibility = "" ) => {
	const properties = new Map<string, { value: string; priority: string }>();
	if ( visibility !== "" ) properties.set( "visibility", { value: visibility, priority: "" } );
	const style = {
		getPropertyValue: ( name: string ) => properties.get( name )?.value ?? "",
		getPropertyPriority: ( name: string ) => properties.get( name )?.priority ?? "",
		setProperty: ( name: string, value: string, priority = "" ) => {
			properties.set( name, { value, priority } );
		},
		removeProperty: ( name: string ) => {
			properties.delete( name );
		}
	};
	return { style, visibility: () => style.getPropertyValue( "visibility" ) };
};

const playerHost: PlayerHost = {
	animations: () => [],
	idOf: () => 0,
	pins: { show: () => undefined, clear: () => undefined },
	scrollWindow: () => undefined,
	holdsMotion: true,
	drawsCanvases: false,
	ownMedia: () => undefined,
	onChange: () => undefined
};

const recordingDataWith = ( images: ImageSample[] ): RecordingData => ( {
	duration: 1000,
	changes: [],
	animationTracks: new Map(),
	animationSources: new Map(),
	ghostSpans: new Map(),
	endRunning: new Map(),
	mediaTracks: new Map(),
	svgTracks: new Map(),
	windowScroll: [],
	elementScroll: new Map(),
	canvasFrames: new Map(),
	images,
	hover: [],
	focus: [],
	values: [],
	endValues: new Map(),
	markers: []
} );

describe("delayed images in replay", () => {
	test("an image is hidden before its recorded time and shown from it on", () => {
		const immediate = fakeImage();
		const delayed = fakeImage( "visible" );
		const player = createPlayer(
			recordingDataWith( [
				{ time: 0, element: immediate as unknown as HTMLImageElement },
				{ time: 500, element: delayed as unknown as HTMLImageElement }
			] ),
			playerHost,
			"start"
		);
		player.seek( 0 );
		expect( immediate.visibility() ).toBe( "" );
		expect( delayed.visibility() ).toBe( "hidden" );
		expect( delayed.style.getPropertyPriority( "visibility" ) ).toBe( "important" );
		player.seek( 250 );
		expect( immediate.visibility() ).toBe( "" );
		expect( delayed.visibility() ).toBe( "hidden" );
		player.seek( 500 );
		expect( delayed.visibility() ).toBe( "visible" );
		player.seek( 100 );
		expect( delayed.visibility() ).toBe( "hidden" );
		expect( delayed.style.getPropertyPriority( "visibility" ) ).toBe( "important" );
	});

	test("an inner scroller is at its start before its first sample", () => {
		let scrolled = { left: 0, top: 0 };
		const scroller = {
			scrollTo: ( options: ScrollToOptions ) => {
				scrolled = { left: options.left ?? 0, top: options.top ?? 0 };
			}
		};
		const player = createPlayer(
			{
				...recordingDataWith( [] ),
				elementScroll: new Map( [
					[ scroller as unknown as Element, [
						{ time: 400, x: 0, y: 300 },
						{ time: 800, x: 0, y: 600 }
					] ]
				] )
			},
			playerHost,
			"start"
		);
		player.seek( 0 );
		expect( scrolled.top ).toBe( 0 );
		player.seek( 399 );
		expect( scrolled.top ).toBe( 0 );
		player.seek( 400 );
		expect( scrolled.top ).toBe( 300 );
		player.seek( 800 );
		expect( scrolled.top ).toBe( 600 );
		player.seek( 100 );
		expect( scrolled.top ).toBe( 0 );
	});

	test("stopping the replay restores the image's own inline visibility", () => {
		const delayed = fakeImage( "visible" );
		const player = createPlayer(
			recordingDataWith( [ { time: 500, element: delayed as unknown as HTMLImageElement } ] ),
			playerHost,
			"start"
		);
		player.seek( 0 );
		expect( delayed.visibility() ).toBe( "hidden" );
		player.stop();
		expect( delayed.visibility() ).toBe( "visible" );
	});
});
