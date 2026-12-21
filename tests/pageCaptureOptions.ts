import assert from "node:assert/strict";
import { runTest } from "./harness.ts";
import { capturePageFromPanel, openOffline, openSavedPage, viewport } from "./pageCaptureSteps.ts";

type OfflineFacts = {
	brand: string;
	color: string;
	scheme: string;
	hasBase: boolean;
	video: {
		sources: number;
		autoplay: boolean;
		readyState: number;
		duration: number;
	} | null;
	text: string;
	password: string;
	area: string;
};

await runTest(
	"pageCaptureOptions",
	async ( { page, openStyleTools, extensionOrigin, settle } ) => {
		const styleTools = await openStyleTools();
		await styleTools.view( "Record" );
		const send = async ( command: Record<string, unknown> ) => {
			await styleTools( `
				const port = chrome.runtime.connect( { name: "sidePanel" } );
				port.postMessage( { ...${
				JSON.stringify( command )
			}, tabId: chrome.devtools.inspectedWindow.tabId } );
				await new Promise( ( resolve ) => setTimeout( resolve, 100 ) );
				port.disconnect();
			` );
			await settle();
		};

		const target = await page.locator( "#edit-target" ).boundingBox();
		if ( !target ) throw new Error( "No edit target" );
		await page.mouse.click( target.x + 5, target.y + 5 );
		await settle();
		await send( { kind: "setVariable", scope: "element", name: "--brand", value: "#00aa00" } );
		await send( { kind: "forceState", state: "hover" } );
		await send( {
			kind: "toolAction",
			view: { tool: "Page", action: { kind: "colorScheme", value: "dark" } }
		} );
		await page.mouse.move( viewport.width - 2, viewport.height - 2 );
		await settle();

		const status = await capturePageFromPanel( styleTools, {
			Edits: true,
			Videos: true,
			Text: true,
			"Open in a new tab": false
		} );
		assert.match( status, /^Saved/ );

		const gallery = await page.context().newPage();
		const html = await openSavedPage(
			gallery,
			extensionOrigin,
			/Page capture options fixture/
		);
		assert.match( html, /data-st-edit="/, "the variable edit marker is kept" );
		assert.match( html, /--brand: #00aa00/, "the variable edit rule is kept" );
		assert.match( html, /data-st-force="hover"/, "the pinned state marker is kept" );
		assert.match( html, /\[data-st-force~="hover"\]/, "the pinned state rules are kept" );
		assert.match( html, /color-scheme: dark/, "the light/dark choice is kept" );
		assert.match( html, /<video[^>]*id="clip"/, "the video element is kept" );
		assert.match(
			html,
			/<source[^>]*src="data:video\/webm/,
			"the video source is saved as an asset"
		);
		assert.match( html, /value="hello text"/, "text field values are saved" );
		assert.match( html, /value="s3cret"/, "password values are saved" );
		assert.match( html, /area text/, "textarea text is saved" );
		assert.match( html, /value=&quot;frame text&quot;/, "the options reach child frames" );
		assert.ok( !/<base[^>]*target="_blank"/.test( html ), "links do not force a new tab" );

		const { offline, requests } = await openOffline( page, html );
		const facts = await offline.evaluate<OfflineFacts>( `( async () => {
			const target = document.querySelector( "#edit-target" );
			const video = document.querySelector( "#clip" );
			if ( video && video.readyState < 1 ) {
				await new Promise( ( resolve ) => {
					video.addEventListener( "loadedmetadata", resolve, { once: true } );
					video.addEventListener( "error", resolve, { once: true } );
					setTimeout( resolve, 4000 );
				} );
			}
			return {
				brand: getComputedStyle( target ).getPropertyValue( "--brand" ).trim(),
				color: getComputedStyle( target ).color,
				scheme: getComputedStyle( document.documentElement ).colorScheme,
				hasBase: document.querySelector( "base" ) !== null,
				video: video
					? {
						sources: video.querySelectorAll( "source" ).length,
						autoplay: video.autoplay,
						readyState: video.readyState,
						duration: Number.isFinite( video.duration ) ? video.duration : 0
					}
					: null,
				text: document.querySelector( "#text" ).value,
				password: document.querySelector( "#password" ).value,
				area: document.querySelector( "#area" ).value
			};
		} )()` );
		assert.deepEqual( requests, [], "the saved page makes no requests" );
		assert.equal( facts.brand, "#00aa00", "the variable edit renders offline" );
		assert.equal( facts.color, "rgb(255, 0, 0)", "the pinned hover renders offline" );
		assert.equal( facts.scheme, "dark", "the light/dark choice renders offline" );
		assert.equal( facts.hasBase, false, "no base element is saved" );
		assert.ok( facts.video, "the video survives offline" );
		assert.equal( facts.video.sources, 1, "the video keeps its source" );
		assert.equal( facts.video.autoplay, false, "the video does not autoplay" );
		assert.ok(
			facts.video.readyState >= 1,
			`the video loads its metadata (${facts.video.readyState})`
		);
		assert.ok(
			facts.video.duration > 0,
			`the video can play offline (${facts.video.duration}s)`
		);
		assert.equal( facts.text, "hello text", "the text value renders offline" );
		assert.equal( facts.password, "s3cret", "the password value renders offline" );
		assert.equal( facts.area, "area text", "the textarea value renders offline" );
		await page.context().setOffline( false );
	},
	"page-capture-options.html",
	180_000
);
