import { describe, expect, test } from "bun:test";
import { entryRecordOf, joinContent } from "../../src/library/content";
import type { NewEntry } from "../../src/library/model";
import type { NewPage, PageDocument } from "../../src/shared/capture/pageCapture";
import { assembleDocument, assetNameOf, assetNamesIn, assetUrlsOf, htmlLengthOf, inlineAssets, isCapturedDocument, isPageCaptureOptions, isPageDocument, replaceAssetUrls } from "../../src/shared/capture/pageCapture";
import { emptyElements } from "../../src/shared/capture/pageCompare";
import type { FileRef, StoredFile } from "../../src/shared/capture/storedCapture";

const png = "data:image/png;base64,iVBORw0KGgoAAAA=";

describe("asset urls", () => {
	test("are replaced in one pass in CSS, attributes and source sets", () => {
		const html = [
			"<style>.a { background: url(\"https://cdn.example/a.png\"); }</style>",
			"<img src=\"https://cdn.example/b.jpg?w=1&amp;h=2\" alt=\"\">",
			"<img srcset=\"https://cdn.example/a.png 1x, https://cdn.example/c.png 2x\">",
			"<div style=\"background: url(&quot;https://cdn.example/a.png&quot;)\"></div>",
			"<a href=\"https://example.com/page\">link</a>"
		]
			.join( "" );
		const replaced = replaceAssetUrls(
			html,
			new Map( [
				[ "https://cdn.example/a.png", "st-asset:a.png" ],
				[ "https://cdn.example/b.jpg?w=1&h=2", "st-asset:b.jpg" ],
				[ "https://cdn.example/c.png", "st-asset:c.png" ]
			] )
		);
		expect( replaced ).toContain( "url(\"st-asset:a.png\")" );
		expect( replaced ).toContain( "src=\"st-asset:b.jpg\"" );
		expect( replaced ).toContain( "srcset=\"st-asset:a.png 1x, st-asset:c.png 2x\"" );
		expect( replaced ).toContain( "url(&quot;st-asset:a.png&quot;)" );
		expect( replaced ).toContain( "href=\"https://example.com/page\"" );
	});

	test("urls joined by a bare comma are replaced one by one", () => {
		const replaced = replaceAssetUrls(
			"<img srcset=\"https://cdn.example/a.png,https://cdn.example/c.png 2x\">",
			new Map( [
				[ "https://cdn.example/a.png", "st-asset:a.png" ],
				[ "https://cdn.example/c.png", "st-asset:c.png" ]
			] )
		);
		expect( replaced ).toContain( "srcset=\"st-asset:a.png,st-asset:c.png 2x\"" );
	});

	test("names are safe file names and stay unique", () => {
		const taken = new Set<string>();
		expect( assetNameOf( "https://cdn.example/img/Hero%20Image.PNG?x=1", "image/png", taken ) )
			.toBe(
				"hero-image.png"
			);
		expect( assetNameOf( "https://other.example/hero-image.png", "image/png", taken ) ).toBe(
			"hero-image-2.png"
		);
		expect( assetNameOf( "https://cdn.example/", "font/woff2", taken ) ).toBe( "asset.woff2" );
	});

	test("placeholders are inlined from stored files", () => {
		const html =
			"<img src=\"st-asset:a.png\"><i style=\"background: url(st-asset:missing.png)\"></i>";
		expect( assetNamesIn( html ) ).toEqual( [ "a.png", "missing.png" ] );
		expect( inlineAssets( html, new Map( [ [ "a.png", png ] ] ) ) ).toBe(
			`<img src="${png}"><i style="background: url(st-asset:missing.png)"></i>`
		);
	});
});

const inner: PageDocument = {
	html: "<p class=\"inner\">Inner \"quoted\" &amp; <img src=\"https://cdn.example/a.png\"></p>",
	assetUrls: [ "https://cdn.example/a.png" ],
	frames: []
};

const outer: PageDocument = {
	html:
		"<main><iframe sandbox=\"\" data-st-page-frame=\"0\"></iframe><iframe sandbox=\"\" data-st-page-frame=\"1\"></iframe><iframe sandbox=\"\" data-st-page-frame=\"2\"></iframe></main>",
	assetUrls: [ "https://cdn.example/b.png" ],
	frames: [
		{ marker: 0, content: { kind: "document", document: inner } },
		{ marker: 1, content: { kind: "still", image: png } },
		{ marker: 2, content: { kind: "empty" } }
	]
};

describe("page documents", () => {
	test("capture options need all four flags", () => {
		const options = {
			savesEdits: true,
			savesVideos: false,
			savesText: true,
			linksInNewTab: false
		};
		expect( isPageCaptureOptions( options ) ).toBe( true );
		expect( isPageCaptureOptions( { ...options, savesText: "yes" } ) ).toBe( false );
		expect( isPageCaptureOptions( { ...options, linksInNewTab: undefined } ) ).toBe( false );
	});

	test("frames nest as escaped srcdoc with their assets replaced first", () => {
		const html = assembleDocument(
			outer,
			new Map( [ [ "https://cdn.example/a.png", "st-asset:a.png" ] ] )
		);
		expect( html ).not.toContain( "data-st-page-frame" );
		const parsed = /srcdoc="([^"]*)"/.exec( html )?.[1] ?? "";
		const unescaped = parsed.replaceAll( "&quot;", "\"" ).replaceAll( "&amp;", "&" );
		expect( unescaped ).toBe(
			"<p class=\"inner\">Inner \"quoted\" &amp; <img src=\"st-asset:a.png\"></p>"
		);
		expect( html ).toContain( "<iframe sandbox=\"\"></iframe></main>" );
		expect( html ).toContain( png );
	});

	test("asset urls and lengths cover every nested document", () => {
		expect( assetUrlsOf( outer ) ).toEqual( [
			"https://cdn.example/b.png",
			"https://cdn.example/a.png"
		] );
		expect( htmlLengthOf( outer ) ).toBe( outer.html.length + inner.html.length );
		expect( isPageDocument( outer ) ).toBe( true );
	});

	test("frame answers are validated", () => {
		const answer = {
			html: "<html></html>",
			assetUrls: [ "https://cdn.example/a.png" ],
			frames: [ {
				marker: 0,
				token: "abc",
				box: { left: 0, top: 0, width: 10, height: 10 },
				still: null
			} ],
			unreadableSheets: []
		};
		expect( isCapturedDocument( answer ) ).toBe( true );
		expect( isCapturedDocument( { ...answer, html: 4 } ) ).toBe( false );
		expect( isCapturedDocument( { ...answer, frames: [ { marker: "0" } ] } ) ).toBe( false );
		expect(
			isCapturedDocument( {
				...answer,
				frames: [ { ...answer.frames[0], still: "javascript:alert(1)" } ]
			} )
		)
			.toBe( false );
	});
});

const readerOf = ( files: StoredFile[] ) => async ( { path }: FileRef ) => {
	const file = files.find( ( candidate ) => candidate.path === path );
	return file
		? `data:${file.blob.type};base64,${
			Buffer.from( await file.blob.arrayBuffer() ).toString( "base64" )
		}`
		: null;
};

const newPage: NewPage = {
	label: "v2",
	build: "2.0.0",
	size: { width: 1200, height: 3000 },
	viewport: { width: 1200, height: 800, scrollX: 0, scrollY: 0 },
	screenshotHeight: 3000,
	palette: [ { hex: "#ffffff", share: 0.8 } ],
	svgs: [],
	animations: [],
	assets: [ { name: "a.png", url: "https://cdn.example/a.png", type: "image/png", size: 4 } ],
	missingAssets: 1,
	unreadableSheets: [],
	screenshot: png,
	thumbnail: png,
	elements: emptyElements,
	profile: null,
	assetFiles: [ { path: "assets/a.png", blob: new Blob( [ "four" ], { type: "image/png" } ) } ]
};

const pageEntry: NewEntry = {
	name: "Page - Example",
	category: "Page",
	size: { width: 1200, height: 3000 },
	sourceUrl: "https://example.com/",
	sourceTitle: "Example",
	html: "",
	css: "",
	component: null,
	screen: null,
	tokens: null,
	recording: null,
	page: newPage
};

describe("page entries", () => {
	test("store the snapshot, screenshot, elements and assets as files", async () => {
		const { entry, files } = entryRecordOf( pageEntry, "<html></html>", {
			id: "p",
			savedAt: 1
		} );
		expect( entry.kind ).toBe( "page" );
		expect( entry.hasSnapshot ).toBe( true );
		expect( entry.thumbnail?.path ).toBe( "page-thumbnail.png" );
		expect( files.map( ( { path } ) => path ).sort() ).toEqual( [
			"assets/a.png",
			"elements.json",
			"entry.json",
			"page-screenshot.png",
			"page-thumbnail.png",
			"snapshot.html"
		] );
		const stored = JSON.parse(
			await files.find( ( { path } ) => path === "entry.json" )?.blob.text() ?? "{}"
		);
		expect( JSON.stringify( stored ) ).not.toContain( "base64" );
		const joined = await joinContent( stored, readerOf( files ) );
		expect( joined.page?.screenshot?.path ).toBe( "page-screenshot.png" );
		expect( joined.page?.elements.path ).toBe( "elements.json" );
		expect( joined.page?.assets ).toEqual( newPage.assets );
	});
});
