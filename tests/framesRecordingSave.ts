import assert from "node:assert/strict";
import type { Page } from "playwright";
import { loadedFrameAt } from "./frameRects.ts";
import { eventually, runTest } from "./harness.ts";

type Box = { left: number; top: number };

const sampleCount = 5;
const sampleEveryMs = 300;
const pixelTolerance = 1;
const savedFrame = `document.querySelector( ".recordingFrame" ).contentDocument`;

const readSavedSlider = ( gallery: Page ) =>
	gallery.evaluate<Box | null>( `( () => {
		const replayed = ${savedFrame};
		const frame = replayed?.querySelector( "iframe" );
		const slider = frame?.contentDocument?.getElementById( "slider" );
		if ( !frame || !slider ) return null;
		const outer = frame.getBoundingClientRect();
		const scale = outer.width / frame.offsetWidth;
		const inner = slider.getBoundingClientRect();
		return {
			left: outer.left + ( frame.clientLeft + inner.left ) * scale,
			top: outer.top + ( frame.clientTop + inner.top ) * scale
		};
	} )()` );

const seekSaved = async ( gallery: Page, time: number ) => {
	await gallery.evaluate( `( () => {
		const slider = document.querySelector( 'input[aria-label="Recording position"]' );
		slider.value = ${time};
		slider.dispatchEvent( new Event( "input", { bubbles: true } ) );
		return 0;
	} )()` );
	await gallery.waitForTimeout( 150 );
};

const isClose = ( found: Box, expected: Box ) =>
	Math.abs( found.left - expected.left ) <= pixelTolerance
	&& Math.abs( found.top - expected.top ) <= pixelTolerance;

await runTest(
	"framesRecordingSave",
	async ( { page, openStyleTools, extensionOrigin } ) => {
		const styleTools = await openStyleTools();
		const frame = await loadedFrameAt( page.mainFrame(), "#saved" );
		const frameBox = await page.evaluate<Box>( `( () => {
			const frame = document.getElementById( "saved" );
			const { left, top } = frame.getBoundingClientRect();
			return { left: left + frame.clientLeft, top: top + frame.clientTop };
		} )()` );
		const readLive = async () => {
			const inner = await frame.evaluate<{ epoch: number } & Box>( `( () => {
				const { left, top } = document.getElementById( "slider" ).getBoundingClientRect();
				return { epoch: performance.timeOrigin + performance.now(), left, top };
			} )()` );
			return { ...inner, left: frameBox.left + inner.left, top: frameBox.top + inner.top };
		};
		const recording = () =>
			styleTools<{ phase: string; startedAt: number }>( `
				const snapshot = await chrome.runtime.sendMessage( {
					type: "motionSnapshot",
					tabId: chrome.devtools.inspectedWindow.tabId,
					scope: "page"
				} );
				return snapshot.recording;
			` );
		const seekLive = ( time: number ) =>
			styleTools( `
				const slider = document.querySelector( '[aria-label="Recording position"]' );
				slider.value = ${time};
				slider.dispatchEvent( new Event( "input", { bubbles: true } ) );
				await new Promise( ( resolve ) => setTimeout( resolve, 250 ) );
			` );

		await styleTools.view( "Record" );
		await page.waitForTimeout( 1200 );
		await styleTools( `
			const performance = await waitFor( () => [ ...document.querySelectorAll( "label.check" ) ].find( ( label ) => label.textContent.trim() === "Measure performance" ) );
			if ( performance.querySelector( "input" ).checked ) performance.querySelector( "input" ).click();
			( await waitFor( () => byText( "button", "Start recording" ) ) ).click();
		` );
		await page.waitForTimeout( 300 );
		const { startedAt } = await recording();
		const topStart = await page.evaluate<number>( "performance.timeOrigin" ) + startedAt;
		const times: number[] = [];
		for ( let index = 0; index < sampleCount; index++ ) {
			await page.waitForTimeout( sampleEveryMs );
			times.push( Math.round( ( await readLive() ).epoch - topStart ) );
		}
		await styleTools( `byText( "button", "Stop" ).click();` );
		assert.equal(
			await eventually(
				async () => ( await recording() ).phase,
				( phase ) => phase === "replay"
			),
			"replay"
		);
		await page.waitForTimeout( 500 );
		const liveReplay: Box[] = [];
		for ( const time of times ) {
			await seekLive( time );
			liveReplay.push( await readLive() );
		}
		const moved = liveReplay.filter(
			( box ) =>
				Math.abs( box.left - ( liveReplay[0]?.left ?? 0 ) ) > 1
				|| Math.abs( box.top - ( liveReplay[0]?.top ?? 0 ) ) > 1
		);
		assert.ok( moved.length > 0, "the live replay moves the frame's element" );

		await styleTools( `
			( await waitFor( () => byText( "button", "Save recording" ) ) ).click();
			await waitFor( () => /Saved to Library|Couldn't save/.test( document.body.innerText ), 30000 );
			if ( !/Saved to Library/.test( document.body.innerText ) ) throw new Error( "The recording wasn't saved" );
		` );

		const gallery = await page.context().newPage();
		await gallery.goto( `${extensionOrigin}/gallery/gallery.html` );
		const item = gallery.locator( ".libraryItem", { hasText: "Recording" } ).first();
		await item.waitFor();
		await item.locator( ".preview" ).click();
		await gallery.waitForSelector( "input[aria-label=\"Recording position\"]" );
		assert.ok(
			await eventually( () => readSavedSlider( gallery ), ( box ) => box !== null, 10_000 ),
			"the saved recording replays the frame's content inside its frame"
		);
		assert.deepEqual(
			await gallery.evaluate<{ sandbox: string | null; scripts: number }>( `( () => {
				const frame = ${savedFrame}.querySelector( "iframe" );
				return { sandbox: frame.getAttribute( "sandbox" ), scripts: frame.contentDocument.scripts.length };
			} )()` ),
			{ sandbox: "allow-same-origin", scripts: 0 },
			"the saved frame can't run scripts and carries none"
		);

		for ( const [ index, time ] of times.entries() ) {
			const expected = liveReplay[index];
			if ( !expected ) throw new Error( "No live replay sample" );
			await seekSaved( gallery, time );
			const replayed = await eventually(
				() => readSavedSlider( gallery ),
				( box ) => box !== null && isClose( box, expected )
			);
			assert.ok(
				replayed && isClose( replayed, expected ),
				`the frame's element at ${time} ms sits where the live replay put it: ${
					JSON.stringify( replayed )
				} vs ${JSON.stringify( expected )}`
			);
		}

		await styleTools( `byText( "button", "Leave replay" ).click();` );
		await page.goto( "about:blank" );
		await gallery.reload();
		await gallery.waitForSelector( "input[aria-label=\"Recording position\"]" );
		const middle = liveReplay[2];
		if ( !middle ) throw new Error( "No middle sample" );
		await eventually( () => readSavedSlider( gallery ), ( box ) => box !== null, 10_000 );
		await seekSaved( gallery, times[2] ?? 0 );
		const reopened = await eventually(
			() => readSavedSlider( gallery ),
			( box ) => box !== null && isClose( box, middle )
		);
		assert.ok(
			reopened && isClose( reopened, middle ),
			`the frame replays after the page has gone: ${JSON.stringify( reopened )} vs ${
				JSON.stringify( middle )
			}`
		);
	},
	"frames-recording-save.html",
	120_000
);
