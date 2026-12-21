import { describe, expect, test } from "bun:test";
import { joinRecording, splitRecording } from "../../src/shared/capture/storedCapture";
import type { SavedRecording } from "../../src/shared/motion/recording";
import { cssUrlsIn, effectTimingOf, factsOf, isSavedRecording, isWebUrl, partsOf, recordingFileName, replayEntryIdOf, replayHashOf, savedTimingOf, urlReplacerOf } from "../../src/shared/motion/recording";
import { animationKeyOf } from "../../src/tools/motion/recording/recordingData";

const savedRecordingOf = ( overrides: Partial<SavedRecording> = {} ): SavedRecording => ( {
	duration: 1200,
	viewport: { width: 1200, height: 800 },
	quirks: false,
	document: {
		id: 1,
		root: {
			kind: "element",
			id: 2,
			tag: "html",
			namespace: null,
			attributes: [],
			children: [],
			content: null,
			shadow: null,
			field: null
		},
		adopted: [],
		pins: ""
	},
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

describe("recording parts", () => {
	test("a long text splits into parts that join back", () => {
		const text = "abcdefghij";
		const parts = partsOf( text, 4 );
		expect( parts ).toEqual( [ "abcd", "efgh", "ij" ] );
		expect( parts.join( "" ) ).toBe( text );
	});

	test("an empty text is still one part", () => {
		expect( partsOf( "", 4 ) ).toEqual( [ "" ] );
	});
});

describe("asset urls", () => {
	test("web urls in css are found, data urls are not", () => {
		const css =
			`a { background: url("https://a.test/x.png"), url(data:image/png;base64,AA) } b { mask: url( 'http://b.test/m.svg' ) }`;
		expect( cssUrlsIn( css ) ).toEqual( [ "https://a.test/x.png", "http://b.test/m.svg" ] );
		expect( isWebUrl( "https://a.test" ) ).toBe( true );
		expect( isWebUrl( "blob:chrome-extension://x/1" ) ).toBe( false );
	});

	test("replacements match whole urls, the longest first", () => {
		const rewrite = urlReplacerOf(
			new Map( [
				[ "https://a.test/x.png", "blob:1" ],
				[ "https://a.test/x.png?v=2", "blob:2" ]
			] )
		);
		expect( rewrite( `url("https://a.test/x.png")` ) ).toBe( `url("blob:1")` );
		expect( rewrite( `url(https://a.test/x.png?v=2)` ) ).toBe( "url(blob:2)" );
		expect( rewrite( "https://a.test/x.pngs" ) ).toBe( "https://a.test/x.pngs" );
		expect( rewrite( "https://a.test/x.png 2x, https://a.test/x.png?v=2 3x" ) ).toBe(
			"blob:1 2x, blob:2 3x"
		);
	});

	test("no replacements leave the text alone", () => {
		expect( urlReplacerOf( new Map() )( "url(https://a.test/x.png)" ) ).toBe(
			"url(https://a.test/x.png)"
		);
	});
});

describe("animation timing", () => {
	test("infinite counts survive JSON", () => {
		const saved = savedTimingOf( { duration: 400, iterations: Infinity, easing: "ease-in" } );
		const restored = effectTimingOf( JSON.parse( JSON.stringify( saved ) ) );
		expect( restored.iterations ).toBe( Infinity );
		expect( restored.duration ).toBe( 400 );
		expect( restored.easing ).toBe( "ease-in" );
		expect( restored.fill ).toBe( "auto" );
	});

	test("an auto duration stays auto", () => {
		expect( savedTimingOf( {} ).duration ).toBe( "auto" );
		expect( effectTimingOf( savedTimingOf( {} ) ).duration ).toBe( "auto" );
	});
});

describe("animation keys", () => {
	test("css and transition keys follow the owner, scripts their own id", () => {
		const owner = {} as Element;
		expect(
			animationKeyOf( { kind: "css", owner, pseudoElement: "::before", name: "spin" }, 7, 9 )
		)
			.toBe( "css:7::before:spin" );
		expect(
			animationKeyOf(
				{ kind: "transition", owner: null, pseudoElement: null, name: "opacity" },
				0,
				9
			)
		)
			.toBe( "transition:0:opacity" );
		expect(
			animationKeyOf( { kind: "script", owner, pseudoElement: null, name: "" }, 7, 9 )
		)
			.toBe( "script:9" );
	});
});

describe("replay links", () => {
	test("entry ids round-trip through the replay hash", () => {
		expect( replayHashOf( "abc-123" ) ).toBe( "entry/abc-123" );
		expect( replayEntryIdOf( `#${replayHashOf( "abc-123" )}` ) ).toBe( "abc-123" );
		expect( replayEntryIdOf( "#entry/a%2Fb" ) ).toBe( "a/b" );
		expect( replayEntryIdOf( "#entry/" ) ).toBeNull();
		expect( replayEntryIdOf( "" ) ).toBeNull();
		expect( replayEntryIdOf( "#other/abc" ) ).toBeNull();
	});
});

describe("saved recordings", () => {
	test("a complete recording is accepted", () => {
		expect( isSavedRecording( JSON.parse( JSON.stringify( savedRecordingOf() ) ) ) ).toBe(
			true
		);
	});

	test("a recording with a missing track is rejected", () => {
		const { markers: _markers, ...broken } = savedRecordingOf();
		expect( isSavedRecording( broken ) ).toBe( false );
		expect( isSavedRecording( null ) ).toBe( false );
		expect( isSavedRecording( { ...savedRecordingOf(), duration: "1s" } ) ).toBe( false );
	});

	test("delayed image times are required and checked", () => {
		expect( isSavedRecording( savedRecordingOf( { images: [ { target: 2, time: 0 } ] } ) ) )
			.toBe( true );
		expect( isSavedRecording( savedRecordingOf( { images: [ { target: 2, time: 420 } ] } ) ) )
			.toBe( true );
		const { images: _images, ...withoutImages } = savedRecordingOf();
		expect( isSavedRecording( withoutImages ) ).toBe( false );
		expect( isSavedRecording( savedRecordingOf( { images: [ { target: 2, time: -1 } ] } ) ) )
			.toBe( false );
		expect(
			isSavedRecording(
				savedRecordingOf( { images: [ { target: 2, time: "0" } ] as never } )
			)
		)
			.toBe( false );
	});

	test("facts come from the recording", () => {
		expect(
			factsOf(
				savedRecordingOf( {
					changes: [ { kind: "text", time: 5, target: 3, before: "a", after: "b" } ]
				} )
			)
		)
			.toEqual( { duration: 1200, width: 1200, height: 800, changes: 1 } );
	});

	test("the recording data is its own file beside the still", async () => {
		const still = "data:image/png;base64,iVBORw0KGgo=";
		const { stored, files } = splitRecording( {
			duration: 1200,
			width: 1200,
			height: 800,
			changes: 1,
			still,
			data: "{}"
		} );
		expect( files.map( ( { path } ) => path ) ).toContain( recordingFileName );
		expect( stored.still?.type ).toBe( "image/png" );
		const joined = await joinRecording( stored, async () => still );
		expect( joined ).toEqual( { duration: 1200, width: 1200, height: 800, changes: 1, still } );
	});
});
