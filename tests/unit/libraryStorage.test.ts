import { describe, expect, test } from "bun:test";
import { contentFile, entryRecordOf, joinContent, snapshotFile, splitContent } from "../../src/library/content";
import { entryFolderOf, pendingFolderOf, siteFolderOf } from "../../src/library/files";
import type { NewEntry } from "../../src/library/model";
import { hostOf } from "../../src/library/model";
import type { ComponentCapture } from "../../src/shared/capture/components";
import type { FileRef, StoredFile } from "../../src/shared/capture/storedCapture";
import { isSafeFileName, joinCapture, joinScreen, splitCapture, splitScreen } from "../../src/shared/capture/storedCapture";
import { base64Of, bytesOfDataUrl, dataUrlOf } from "../../src/shared/dataUrl";

const pngBytes = new Uint8Array( [ 137, 80, 78, 71, 13, 10, 26, 10, 0, 1, 2, 255 ] );
const fontBytes = new Uint8Array( [ 119, 79, 70, 50, 9, 8, 7 ] );
const png = dataUrlOf( "image/png", pngBytes );
const font = dataUrlOf( "font/woff2", fontBytes );

const captureOf = ( overrides: Partial<ComponentCapture> = {} ): ComponentCapture => ( {
	name: "Call to action",
	kind: "Button",
	className: "call-to-action",
	html: "<button class=\"call-to-action\">Go</button>",
	rules: [],
	statesWithStyles: [ "default" ],
	disabledSelector: ":disabled",
	usesDisabledAttribute: true,
	browserFocusRing: false,
	rootCss: "@font-face { src: url(\"assets/sans.woff2\"); }",
	rootVariables: [],
	scopedCss: [],
	backdrop: "#ffffff",
	anatomy: {
		width: 80,
		height: 32,
		padding: { top: 4, right: 8, bottom: 4, left: 8 },
		gap: null,
		radius: 6,
		parts: []
	},
	variants: [],
	tokensUsed: [],
	code: { css: "", html: "", react: "", tailwind: "", tailwindReact: "", theme: "", js: "" },
	size: { width: 80, height: 32 },
	rootShift: { x: 0, y: 0 },
	sourceUrl: "https://example.com/page",
	sourceTitle: "Example",
	handlers: [],
	animations: [],
	image: png,
	backdropImage: { src: png, left: 4, top: 6, width: 120, height: 60 },
	assets: [ {
		name: "sans.woff2",
		kind: "font",
		type: "font/woff2",
		size: 999,
		source: "https://example.com/sans.woff2",
		data: font
	} ],
	...overrides
} );

const readerOf = ( files: StoredFile[] ) => {
	const byPath = new Map( files.map( ( file ) => [ file.path, file.blob ] ) );
	return async ( { path, type }: FileRef ) => {
		const blob = byPath.get( path );
		return blob ? dataUrlOf( type, new Uint8Array( await blob.arrayBuffer() ) ) : null;
	};
};

describe("data URLs", () => {
	test("round trip bytes and keep the type", () => {
		const decoded = bytesOfDataUrl( png );
		expect( decoded?.type ).toBe( "image/png" );
		expect( [ ...decoded?.bytes ?? [] ] ).toEqual( [ ...pngBytes ] );
	});

	test("decode percent-encoded text", () => {
		const decoded = bytesOfDataUrl( "data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E" );
		expect( decoded?.type ).toBe( "image/svg+xml" );
		expect( new TextDecoder().decode( decoded?.bytes ) ).toBe( "<svg/>" );
	});

	test("reject what isn't a data URL", () => {
		expect( bytesOfDataUrl( "https://example.com/a.png" ) ).toBeNull();
		expect( bytesOfDataUrl( "data:image/png;base64,***" ) ).toBeNull();
	});

	test("encode large inputs in chunks", () => {
		const bytes = new Uint8Array( 100_000 ).map( ( _, index ) => index % 256 );
		expect( base64Of( bytes ) ).toBe( Buffer.from( bytes ).toString( "base64" ) );
	});
});

describe("stored captures", () => {
	test("move every binary into files and keep none inline", () => {
		const { stored, files } = splitCapture( captureOf() );
		expect( files.map( ( { path } ) => path ).sort() ).toEqual( [
			"assets/sans.woff2",
			"backdrop.png",
			"image.png"
		] );
		expect( JSON.stringify( stored ) ).not.toContain( "base64" );
		expect( stored.image ).toEqual( { path: "image.png", type: "image/png", size: 12 } );
		expect( stored.backdropImage ).toEqual( {
			left: 4,
			top: 6,
			width: 120,
			height: 60,
			file: { path: "backdrop.png", type: "image/png", size: 12 }
		} );
		expect( stored.assets[0]?.size ).toBe( fontBytes.length );
	});

	test("join back into the same capture", async () => {
		const capture = captureOf();
		const { stored, files } = splitCapture( capture );
		const joined = await joinCapture( stored, readerOf( files ) );
		expect( joined ).toEqual( {
			...capture,
			assets: capture.assets?.map( ( asset ) => ( { ...asset, size: fontBytes.length } ) )
		} );
	});

	test("a capture without binaries stays without them", async () => {
		const capture = captureOf( {
			image: undefined,
			backdropImage: undefined,
			assets: undefined
		} );
		const { stored, files } = splitCapture( capture );
		expect( files ).toEqual( [] );
		expect( stored.image ).toBeNull();
		expect( stored.backdropImage ).toBeNull();
		const joined = await joinCapture( stored, readerOf( files ) );
		expect( joined.image ).toBeUndefined();
		expect( joined.backdropImage ).toBeUndefined();
		expect( joined.assets ).toEqual( [] );
	});

	test("missing files are left out instead of breaking the capture", async () => {
		const { stored, files } = splitCapture( captureOf() );
		const joined = await joinCapture(
			stored,
			readerOf( files.filter( ( { path } ) => path === "image.png" ) )
		);
		expect( joined.image ).toBe( png );
		expect( joined.backdropImage ).toBeUndefined();
		expect( joined.assets ).toEqual( [] );
	});

	test("asset names that aren't plain file names are dropped", () => {
		const asset = captureOf().assets?.[0];
		if ( !asset ) throw new Error( "No asset" );
		const { stored, files } = splitCapture( captureOf( {
			assets: [ "../x.woff2", "a/b.png", ".hidden", "ok-2.woff2" ].map( ( name ) => ( {
				...asset,
				name
			} ) )
		} ) );
		expect( stored.assets.map( ( { name } ) => name ) ).toEqual( [ "ok-2.woff2" ] );
		expect( files.map( ( { path } ) => path ) ).toContain( "assets/ok-2.woff2" );
		expect( isSafeFileName( "inter-400-normal.woff2" ) ).toBe( true );
		expect( isSafeFileName( ".." ) ).toBe( false );
	});

	test("screens keep their image as a file", async () => {
		const screen = { image: png, width: 1200, height: 800, annotations: [] };
		const { stored, files } = splitScreen( screen );
		expect( stored.image?.path ).toBe( "screen.png" );
		expect( await joinScreen( stored, readerOf( files ) ) ).toEqual( screen );
	});
});

const newEntryOf = ( overrides: Partial<NewEntry> = {} ): NewEntry => ( {
	name: "Call to action",
	category: "Button",
	size: { width: 80, height: 32 },
	sourceUrl: "https://example.com/page",
	sourceTitle: "Example",
	html: "<button>Go</button>",
	css: ".a {}",
	component: captureOf(),
	screen: null,
	tokens: null,
	recording: null,
	page: null,
	...overrides
} );

describe("library entries", () => {
	test("the index record holds only metadata", () => {
		const { entry, files } = entryRecordOf( newEntryOf(), null, { id: "abc", savedAt: 7 } );
		expect( entry ).toEqual( {
			id: "abc",
			name: "Call to action",
			category: "Button",
			size: { width: 80, height: 32 },
			sourceUrl: "https://example.com/page",
			sourceTitle: "Example",
			host: "example.com",
			kind: "component",
			savedAt: 7,
			bytes: files.reduce( ( total, { blob } ) => total + blob.size, 0 ),
			thumbnail: { path: "image.png", type: "image/png", size: 12 },
			hasHtml: true,
			hasCss: true,
			hasSnapshot: false
		} );
		expect( files.map( ( { path } ) => path ) ).toContain( contentFile );
		expect( files.map( ( { path } ) => path ) ).not.toContain( snapshotFile );
	});

	test("a snapshot is its own file", async () => {
		const { entry, files } = entryRecordOf(
			newEntryOf( { component: null, category: "Page" } ),
			"<p>page</p>",
			{ id: "abc", savedAt: 7 }
		);
		expect( entry.hasSnapshot ).toBe( true );
		expect( entry.kind ).toBe( "markup" );
		expect( entry.thumbnail ).toBeNull();
		const snapshot = files.find( ( { path } ) => path === snapshotFile );
		expect( await snapshot?.blob.text() ).toBe( "<p>page</p>" );
	});

	test("content splits and joins without losing anything", async () => {
		const { html, css, component, screen, tokens, recording, page } = newEntryOf();
		const content = { html, css, component, screen, tokens, recording, page };
		const { stored, files } = splitContent( content );
		expect( JSON.stringify( stored ) ).not.toContain( "base64" );
		const joined = await joinContent( stored, readerOf( files ) );
		expect( joined.component?.image ).toBe( png );
		expect( joined.component?.assets?.[0]?.data ).toBe( font );
		expect( joined.html ).toBe( html );
	});

	test("sites map to folders", () => {
		expect( hostOf( "http://localhost:5173/app" ) ).toBe( "localhost" );
		expect( hostOf( "file:///Users/me/page.html" ) ).toBe( "local" );
		expect( hostOf( "not a url" ) ).toBe( "local" );
		expect( siteFolderOf( "example.com" ) ).toEqual( [ "library", "example.com" ] );
		expect( entryFolderOf( { host: "example.com", id: "abc" } ) ).toEqual( [
			"library",
			"example.com",
			"abc"
		] );
		expect( pendingFolderOf( 12 ) ).toEqual( [ "pending", "12" ] );
	});
});
