import assert from "node:assert/strict";
import { runTest } from "./harness.ts";
import { flatMatchOf, imageDifference } from "./imageDifference.ts";
import { capturePageFromPanel, openOffline, openSavedPage, viewport } from "./pageCaptureSteps.ts";

await runTest(
	"pageCapture",
	async ( { page, openStyleTools, extensionOrigin, settle } ) => {
		const styleTools = await openStyleTools();
		await styleTools.view( "Record" );
		await page.mouse.move( viewport.width - 2, viewport.height - 2 );
		await settle();
		const live = await page.screenshot();
		const liveColors = await page.evaluate<string[]>( `( () => [
			getComputedStyle( document.body ).backgroundColor,
			getComputedStyle( document.querySelector( ".card" ) ).backgroundColor
		] )()` );

		assert.match( await capturePageFromPanel( styleTools ), /^Saved/ );

		const gallery = await page.context().newPage();
		const html = await openSavedPage( gallery, extensionOrigin, /Page capture fixture/ );
		assert.ok( html.startsWith( "<!DOCTYPE html>" ), "the doctype is kept" );
		assert.ok( !/<script(?![^>]*text\/plain)/i.test( html ), "no script can run" );
		assert.ok( !/<script[^>]*>[^<]/i.test( html ), "script placeholders are empty" );
		assert.ok( !/\son\w+=/i.test( html ), "event handler attributes are removed" );
		assert.ok( !/javascript:/i.test( html ), "javascript: links are removed" );
		assert.match( html, /<template shadowrootmode="open">/, "shadow roots are declarative" );
		assert.match( html, /Closed shadow/, "closed shadow roots are captured" );
		assert.match( html, /\.adopted/, "adopted sheets are captured" );
		assert.match( html, /--imported/, "imported sheets are inlined" );
		assert.match( html, /--remote/, "cross-origin sheets are refetched" );
		assert.match( html, /data:font\/woff2;base64,/, "fonts are embedded" );
		assert.match( html, /data:image\/png;base64,/, "images are embedded" );
		assert.match( html, /value="70"/, "form state is kept" );
		assert.match( html, /<animate /, "SMIL animation is kept" );
		assert.ok( !/data-st-/.test( html ), "no StyleTools markers are left" );
		assert.match( html, /<base target="_blank">/, "links open in a new tab by default" );

		const paletteText = await gallery.locator( "[aria-label=\"Palette\"]" ).innerText();
		const hexOf = ( rgb: string ) =>
			`#${
				( rgb.match( /\d+/g ) ?? [] )
					.slice( 0, 3 )
					.map( ( channel ) => Number( channel ).toString( 16 ).padStart( 2, "0" ) )
					.join( "" )
			}`;
		for ( const color of liveColors ) {
			assert.ok(
				paletteText.toLowerCase().includes( hexOf( color ) ),
				`the palette lists ${hexOf( color )}`
			);
		}
		assert.match(
			await gallery.locator( "[aria-label=\"Animations\"]" ).innerText(),
			/spin/,
			"page animations are listed"
		);
		const insets = await gallery.evaluate<number[]>( `( () => {
			const window = document.querySelector( "[aria-label=\\"Page\\"]" ).getBoundingClientRect();
			const stage = document.querySelector( ".snapshotStage" ).getBoundingClientRect();
			return [ stage.left - window.left, window.right - stage.right ];
		} )()` );
		assert.deepEqual(
			insets.map( Math.round ),
			[ 12, 12 ],
			"the page window keeps 12px insets"
		);

		const { offline, requests } = await openOffline( page, html );
		const saved = await offline.screenshot();
		const difference = await imageDifference( offline, live, saved, { tolerance: 24 } );
		assert.ok(
			flatMatchOf( difference ) > 0.99,
			`the saved page matches the live first screen (${flatMatchOf( difference )})`
		);
		assert.deepEqual( requests, [], "the saved page makes no requests" );
		const images = await offline.evaluate<number[]>(
			"[ '#eager', '#lazy' ].map( ( selector ) => document.querySelector( selector ).naturalWidth )"
		);
		assert.ok( images.every( ( width ) => width > 0 ), "images load offline, lazy ones too" );
		assert.equal(
			await offline
				.evaluate<string>(
					"document.getElementById( 'closed-host' ).shadowRoot?.textContent ?? ''"
				)
				.then( ( text ) => text.includes( "Closed shadow" ) ),
			true,
			"the closed shadow root renders"
		);
		await page.context().setOffline( false );
	},
	"page-capture.html",
	120_000
);
