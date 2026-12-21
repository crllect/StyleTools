import assert from "node:assert/strict";
import { runTest } from "./harness.ts";
import { capturePageFromPanel, openOffline, openSavedPage } from "./pageCaptureSteps.ts";

await runTest(
	"pageCaptureFrames",
	async ( { page, openStyleTools, extensionOrigin } ) => {
		const styleTools = await openStyleTools();
		await styleTools.view( "Record" );
		await page.waitForTimeout( 1500 );
		assert.match( await capturePageFromPanel( styleTools ), /^Saved/ );

		const gallery = await page.context().newPage();
		const html = await openSavedPage( gallery, extensionOrigin, /Frames fixture/ );
		assert.ok( !/data-st-page-frame/.test( html ), "every frame marker is resolved" );
		assert.ok( !/allow-scripts/.test( html ), "no saved frame may run scripts" );
		assert.equal(
			( html.match( /<iframe[^>]*sandbox=""[^>]*srcdoc="/g ) ?? [] ).length,
			2,
			"both frames are saved as sandboxed srcdoc"
		);

		const { offline, requests } = await openOffline( page, html );
		const frameTexts = await Promise.all(
			offline
				.frames()
				.filter( ( frame ) => frame !== offline.mainFrame() )
				.map( ( frame ) =>
					frame.evaluate<string>( "document.body?.innerText ?? ''" ).catch( () => "" )
				)
		);
		assert.ok(
			frameTexts.some( ( text ) => text.includes( "Inner" ) ),
			`the same-origin frame shows its button (${JSON.stringify( frameTexts )})`
		);
		assert.ok(
			frameTexts.length >= 3,
			"the cross-origin frame and its nested frame are saved too"
		);
		assert.deepEqual( requests, [], "the saved frames make no requests" );
		await page.context().setOffline( false );
	},
	"frames.html",
	120_000
);
