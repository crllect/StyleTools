import { describe, expect, test } from "bun:test";
import type { ReplayState } from "../../src/shared/motion/motion";
import type { FrameRecordingSnapshot, SavedElement, SavedNode, SavedRecording } from "../../src/shared/motion/recording";
import { createPartReader, factsOf, isFrameRecordingPart, isFrameRecordingSnapshot, isSavedRecording } from "../../src/shared/motion/recording";
import type { NodeAccess, RecordingSources } from "../../src/tools/motion/recording/savedFrames";
import { completeRecording, followAction, frameFactsOf, pairedNodes, unreadableSheetsOf, withFrameFacts } from "../../src/tools/motion/recording/savedFrames";

const elementOf = (
	id: number,
	children: SavedNode[] = [],
	shadow: SavedNode[] | null = null
): SavedElement => ( {
	kind: "element",
	id,
	tag: "div",
	namespace: null,
	attributes: [],
	children,
	content: null,
	shadow: shadow ? { id: id + 1000, children: shadow, adopted: [], pins: "" } : null,
	field: null
} );

const recordingOf = ( overrides: Partial<SavedRecording> = {} ): SavedRecording => ( {
	duration: 1000,
	viewport: { width: 400, height: 300 },
	quirks: false,
	document: { id: 1, root: elementOf( 2 ), adopted: [], pins: "" },
	detached: [],
	changes: [],
	animations: [],
	media: [],
	svgs: [],
	windowScroll: [],
	elementScroll: [],
	canvases: [],
	images: [],
	hover: [],
	focus: [],
	values: [],
	markers: [],
	assets: [],
	unreadableSheets: [],
	frames: [],
	...overrides
} );

const stateOf = ( overrides: Partial<ReplayState> = {} ): ReplayState => ( {
	duration: 1000,
	position: 0,
	direction: 0,
	speed: 1,
	changes: 0,
	markers: [],
	...overrides
} );

type FakeNode = { name: string; children: FakeNode[]; shadow: FakeNode | null };

const fake = (
	name: string,
	children: FakeNode[] = [],
	shadow: FakeNode | null = null
): FakeNode => ( {
	name,
	children,
	shadow
} );

const fakeAccess: NodeAccess<FakeNode> = {
	childrenOf: ( node ) => node.children,
	shadowOf: ( node ) => node.shadow
};

const textChange = { kind: "text" as const, time: 5, target: 3, before: "a", after: "b" };

describe("finding frames in a rebuilt document", () => {
	test("saved ids pair with the nodes built in the same order, through shadow roots", () => {
		const saved = elementOf( 1, [
			{ kind: "text", id: 2, text: "hi" },
			elementOf( 3, [ elementOf( 4 ) ] ),
			elementOf( 5, [], [ elementOf( 6 ) ] )
		] );
		const frameInShadow = fake( "shadow frame" );
		const nestedFrame = fake( "nested frame" );
		const root = fake( "html", [
			fake( "text" ),
			fake( "div", [ nestedFrame ] ),
			fake( "host", [], fake( "root", [ frameInShadow ] ) )
		] );
		const found = pairedNodes( saved, root, new Set( [ 4, 6 ] ), fakeAccess );
		expect( found.get( 4 ) ).toBe( nestedFrame );
		expect( found.get( 6 ) ).toBe( frameInShadow );
	});

	test("a shadow root that couldn't be rebuilt is skipped, not misread", () => {
		const saved = elementOf( 1, [ elementOf( 5, [], [ elementOf( 6 ) ] ) ] );
		const root = fake( "html", [ fake( "host" ) ] );
		expect( pairedNodes( saved, root, new Set( [ 6 ] ), fakeAccess ).size ).toBe( 0 );
	});

	test("nothing wanted walks nothing", () => {
		expect( pairedNodes( elementOf( 1 ), fake( "html" ), new Set(), fakeAccess ).size ).toBe(
			0
		);
	});
});

describe("frames following the page's replay", () => {
	test("a paused page seeks the frame to the page time minus the frame's offset", () => {
		expect( followAction( stateOf( { position: 500 } ), stateOf(), 40 ) ).toEqual( {
			seek: 460,
			play: null,
			isBeforeStart: false
		} );
	});

	test("a frame already in place is left alone", () => {
		expect(
			followAction( stateOf( { position: 500 } ), stateOf( { position: 460 } ), 40 )
		)
			.toEqual( { seek: null, play: null, isBeforeStart: false } );
	});

	test("playing starts the frame at the same speed, then only corrects real drift", () => {
		const parent = stateOf( { position: 500, direction: 1, speed: 0.5 } );
		expect( followAction( parent, stateOf( { position: 460 } ), 40 ) ).toEqual( {
			seek: 460,
			play: { direction: 1, speed: 0.5 },
			isBeforeStart: false
		} );
		const playing = stateOf( { position: 470, direction: 1, speed: 0.5 } );
		expect( followAction( parent, playing, 40 ).seek ).toBe( null );
		expect( followAction( parent, { ...playing, position: 400 }, 40 ).seek ).toBe( 460 );
	});

	test("before the frame started it holds at its start and hides", () => {
		const parent = stateOf( { position: 10, direction: 1 } );
		expect( followAction( parent, stateOf( { position: 0 } ), 40 ) ).toEqual( {
			seek: null,
			play: null,
			isBeforeStart: true
		} );
	});

	test("past the frame's own end it holds at its end", () => {
		const parent = stateOf( { position: 900, direction: 1, duration: 1000 } );
		const child = stateOf( { position: 600, direction: 1, duration: 600 } );
		expect( followAction( parent, child, 0 ) ).toEqual( {
			seek: 600,
			play: { direction: 0, speed: 1 },
			isBeforeStart: false
		} );
	});

	test("playing backwards stops the frame at its start", () => {
		const parent = stateOf( { position: 20, direction: -1 } );
		expect( followAction( parent, stateOf( { position: 0, direction: -1 } ), 40 ).play )
			.toEqual( { direction: 0, speed: 1 } );
	});
});

describe("collecting frame recordings", () => {
	test("each frame's recording, assets and nested frames are filled in", async () => {
		const asked: string[] = [];
		const snapshots: Record<string, FrameRecordingSnapshot> = {
			outer: {
				offset: 12,
				recording: recordingOf( { duration: 900 } ),
				links: [ { target: 7, token: "inner" } ],
				assetUrls: [ "https://a.test/outer.png" ]
			},
			inner: {
				offset: 3,
				recording: recordingOf( { duration: 800 } ),
				links: [],
				assetUrls: []
			}
		};
		const sources: RecordingSources = {
			askFrame: async ( token ) => {
				asked.push( token );
				return snapshots[token] ?? null;
			},
			fetchAssets: async ( urls ) => urls.map( ( url ) => ( { url, data: `data:,${url}` } ) )
		};
		const saved = await completeRecording(
			{
				recording: recordingOf(),
				links: [ { target: 4, token: "outer" }, { target: 5, token: "gone" } ],
				assetUrls: [ "https://a.test/top.png" ]
			},
			sources
		);
		expect( asked.sort() ).toEqual( [ "gone", "inner", "outer" ] );
		expect( saved.assets.map( ( { url } ) => url ) ).toEqual( [ "https://a.test/top.png" ] );
		expect( saved.frames.map( ( { target, offset } ) => ( { target, offset } ) ) ).toEqual( [ {
			target: 4,
			offset: 12
		} ] );
		const outer = saved.frames[0]?.recording;
		expect( outer?.assets.map( ( { url } ) => url ) ).toEqual( [ "https://a.test/outer.png" ] );
		expect( outer?.frames.map( ( { target, offset } ) => ( { target, offset } ) ) ).toEqual( [ {
			target: 7,
			offset: 3
		} ] );
		expect( isSavedRecording( JSON.parse( JSON.stringify( saved ) ) ) ).toBe( true );
	});
});

describe("delayed images in frames", () => {
	test("each document keeps its own image times", async () => {
		const saved = await completeRecording(
			{
				recording: recordingOf( {
					images: [ { target: 2, time: 0 }, { target: 3, time: 450 } ]
				} ),
				links: [ { target: 4, token: "outer" } ],
				assetUrls: []
			},
			{
				askFrame: async () => ( {
					offset: 100,
					recording: recordingOf( { images: [ { target: 5, time: 250 } ] } ),
					links: [],
					assetUrls: []
				} ),
				fetchAssets: async () => []
			}
		);
		expect( saved.images ).toEqual( [ { target: 2, time: 0 }, { target: 3, time: 450 } ] );
		expect( saved.frames[0]?.recording.images ).toEqual( [ { target: 5, time: 250 } ] );
		expect( isSavedRecording( JSON.parse( JSON.stringify( saved ) ) ) ).toBe( true );
	});
});

describe("frame facts", () => {
	const saved = recordingOf( {
		changes: [ textChange ],
		unreadableSheets: [ "a.css" ],
		frames: [ {
			target: 4,
			offset: 100,
			recording: recordingOf( {
				changes: [ textChange, textChange ],
				markers: [ { time: 50, kind: "change" } ],
				unreadableSheets: [ "b.css" ],
				frames: [ {
					target: 9,
					offset: 10,
					recording: recordingOf( {
						changes: [ textChange ],
						markers: [ { time: 5, kind: "hover" }, { time: 5000, kind: "change" } ]
					} )
				} ]
			} )
		} ]
	} );

	test("changes count every frame, nested ones too", () => {
		expect( factsOf( saved ).changes ).toBe( 4 );
	});

	test("frame markers land on the page's timeline, inside its duration", () => {
		const facts = frameFactsOf( saved );
		expect( facts.changes ).toBe( 3 );
		expect( facts.markers ).toEqual( [ { time: 115, kind: "hover" }, {
			time: 150,
			kind: "change"
		} ] );
		const state = withFrameFacts(
			stateOf( { changes: 1, markers: [ { time: 120, kind: "scroll" } ] } ),
			facts
		);
		expect( state.changes ).toBe( 4 );
		expect( state.markers.map( ( { time } ) => time ) ).toEqual( [ 115, 120, 150 ] );
	});

	test("a recording without frames keeps its own state", () => {
		const state = stateOf();
		expect( withFrameFacts( state, frameFactsOf( recordingOf() ) ) ).toBe( state );
	});

	test("unreadable sheets add up across frames", () => {
		expect( unreadableSheetsOf( saved ) ).toBe( 2 );
	});
});

describe("frame recording transfer", () => {
	test("a snapshot from a frame is checked before it is used", () => {
		const snapshot: FrameRecordingSnapshot = {
			offset: 4,
			recording: recordingOf(),
			links: [ { target: 3, token: "abc" } ],
			assetUrls: [ "https://a.test/x.png" ]
		};
		expect( isFrameRecordingSnapshot( JSON.parse( JSON.stringify( snapshot ) ) ) ).toBe( true );
		expect( isFrameRecordingSnapshot( { ...snapshot, offset: "4" } ) ).toBe( false );
		expect( isFrameRecordingSnapshot( { ...snapshot, assetUrls: [ "javascript:alert(1)" ] } ) )
			.toBe( false );
		expect( isFrameRecordingSnapshot( { ...snapshot, links: [ { target: 3 } ] } ) ).toBe(
			false
		);
	});

	test("a saved recording without a frames list is rejected", () => {
		const { frames: _frames, ...withoutFrames } = recordingOf();
		expect( isSavedRecording( withoutFrames ) ).toBe( false );
		expect(
			isSavedRecording( recordingOf( { frames: [ { target: 1, offset: 0 } as never ] } ) )
		)
			.toBe( false );
	});

	test("parts are checked", () => {
		expect( isFrameRecordingPart( { text: "{}", parts: 1 } ) ).toBe( true );
		expect( isFrameRecordingPart( { text: "{}", parts: 0 } ) ).toBe( false );
		expect( isFrameRecordingPart( { text: 3, parts: 1 } ) ).toBe( false );
	});

	test("a part reader produces once and serves every part", async () => {
		let produced = 0;
		const reader = createPartReader( async () => {
			produced++;
			return { text: "abcdefghij", meta: "facts" };
		}, 4 );
		expect( await reader.read( 1 ) ).toBe( null );
		expect( await reader.read( 0 ) ).toEqual( { text: "abcd", parts: 3, meta: "facts" } );
		expect( await reader.read( 1 ) ).toEqual( { text: "efgh", parts: 3, meta: "facts" } );
		expect( await reader.read( 2 ) ).toEqual( { text: "ij", parts: 3, meta: "facts" } );
		expect( await reader.read( 2 ) ).toBe( null );
		expect( produced ).toBe( 1 );
	});

	test("a reset part reader forgets what it produced", async () => {
		const reader = createPartReader( async () => ( { text: "abcdefgh", meta: null } ), 4 );
		await reader.read( 0 );
		reader.reset();
		expect( await reader.read( 1 ) ).toBe( null );
	});

	test("a failed production reads as nothing", async () => {
		const reader = createPartReader<null>( async () => {
			throw new Error( "gone" );
		} );
		expect( await reader.read( 0 ) ).toBe( null );
	});
});

describe("frames that point back at each other", () => {
	test("each frame is asked once, and the total is capped", async () => {
		const asked: string[] = [];
		const looping: FrameRecordingSnapshot = {
			offset: 0,
			recording: recordingOf(),
			links: Array.from( { length: 64 }, ( _, index ) => ( {
				target: index,
				token: `frame-${index % 70}`
			} ) ),
			assetUrls: []
		};
		const saved = await completeRecording(
			{ recording: recordingOf(), links: [ { target: 1, token: "frame-0" } ], assetUrls: [] },
			{
				askFrame: async ( token ) => {
					asked.push( token );
					return {
						...looping,
						links: [ ...looping.links, { target: 99, token: `${token}-x` } ]
					};
				},
				fetchAssets: async () => []
			}
		);
		expect( new Set( asked ).size ).toBe( asked.length );
		expect( asked.length ).toBeLessThanOrEqual( 64 );
		expect( saved.frames ).toHaveLength( 1 );
	});
});
