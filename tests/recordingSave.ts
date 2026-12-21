import assert from "node:assert/strict";
import type { Page } from "playwright";
import { eventually, runTest } from "./harness.ts";

type Reading = { now: number; opacity: number; x: number; open: boolean; counter: string };

const readingScript = ( documentExpression: string ) => `
	const doc = ${documentExpression};
	const view = doc.defaultView;
	const slide = doc.getElementById( "slide" );
	return {
		now: performance.now(),
		opacity: Number( view.getComputedStyle( doc.getElementById( "pulse" ) ).opacity ),
		x: new DOMMatrix( view.getComputedStyle( slide ).transform ).m41,
		open: doc.getElementById( "menu" ).classList.contains( "open" ),
		counter: doc.getElementById( "counter" ).textContent
	};
`;

const savedFrame = `document.querySelector( ".recordingFrame" ).contentDocument`;

const readSaved = ( gallery: Page ) =>
	gallery.evaluate<Reading>( `( () => { ${readingScript( savedFrame )} } )()` );

const seekSaved = async ( gallery: Page, time: number ) => {
	await gallery.evaluate( `( () => {
		const slider = document.querySelector( 'input[aria-label="Recording position"]' );
		slider.value = ${time};
		slider.dispatchEvent( new Event( "input", { bubbles: true } ) );
		return 0;
	} )()` );
	await gallery.waitForTimeout( 150 );
};

const discreteState = ( reading: Reading ) => `${reading.open}|${reading.counter}`;

const compareAt = async ( gallery: Page, sample: Reading, startedAt: number, label: string ) => {
	const exact = sample.now - startedAt;
	const nearest = Math.round( exact );
	const other = nearest === Math.floor( exact ) ? Math.ceil( exact ) : Math.floor( exact );
	await seekSaved( gallery, nearest );
	let replayed = await readSaved( gallery );
	if ( discreteState( replayed ) !== discreteState( sample ) && other !== nearest ) {
		await seekSaved( gallery, other );
		replayed = await readSaved( gallery );
	}
	const at = `${label} at ${exact.toFixed( 1 )} ms`;
	assert.ok(
		Math.abs( replayed.opacity - sample.opacity ) < 0.05,
		`CSS animation ${at}: ${replayed.opacity} vs ${sample.opacity}`
	);
	assert.ok(
		Math.abs( replayed.x - sample.x ) < 6,
		`Web Animation ${at}: ${replayed.x} vs ${sample.x}`
	);
	assert.equal( replayed.open, sample.open, `script-driven menu ${at}` );
	assert.equal( replayed.counter, sample.counter, `script-written text ${at}` );
};

const paintedCanvasPixel = async ( gallery: Page ) => {
	const center = await gallery.evaluate<{ x: number; y: number }>( `( () => {
		const frame = document.querySelector( ".recordingFrame" );
		const frameBox = frame.getBoundingClientRect();
		const scale = frameBox.width / frame.offsetWidth;
		const canvas = frame.contentDocument.getElementById( "canvas" ).getBoundingClientRect();
		return { x: frameBox.x + ( canvas.x + canvas.width / 2 ) * scale, y: frameBox.y + ( canvas.y + canvas.height / 2 ) * scale };
	} )()` );
	const shot = await gallery.screenshot( {
		clip: { x: Math.round( center.x ), y: Math.round( center.y ), width: 1, height: 1 }
	} );
	return gallery.evaluate<number[]>( `( async () => {
		const bytes = Uint8Array.from( atob( "${
		shot.toString( "base64" )
	}" ), ( character ) => character.charCodeAt( 0 ) );
		const bitmap = await createImageBitmap( new Blob( [ bytes ], { type: "image/png" } ) );
		const context = new OffscreenCanvas( 1, 1 ).getContext( "2d" );
		context.drawImage( bitmap, 0, 0 );
		return [ ...context.getImageData( 0, 0, 1, 1 ).data ];
	} )()` );
};

const channelsClose = ( first: number[], second: number[] ) =>
	first.every( ( channel, index ) => Math.abs( channel - ( second[index] ?? 0 ) ) <= 8 );

const reopenSavedRecording = async ( gallery: Page ) => {
	await gallery.reload();
	await gallery.waitForSelector( "input[aria-label=\"Recording position\"]" );
	await gallery.waitForSelector( ".recordingFrame" );
};

await runTest(
	"recordingSave",
	async ( { page, inPanel, openStyleTools, extensionOrigin } ) => {
		const styleTools = await openStyleTools();
		await styleTools.view( "Record" );
		await page.waitForTimeout( 1200 );
		const recording = () =>
			styleTools<{ phase: string; startedAt: number }>( `
				const snapshot = await chrome.runtime.sendMessage( {
					type: "motionSnapshot",
					tabId: chrome.devtools.inspectedWindow.tabId,
					scope: "page"
				} );
				return snapshot.recording;
			` );
		await page.evaluate( `( () => {
			const ticker = document.createElement( "span" );
			ticker.id = "ticker";
			ticker.textContent = "0";
			document.body.append( ticker );
			let ticks = 0;
			setInterval( () => {
				ticker.textContent = String( ++ticks );
			}, 1 );
			return 0;
		} )()` );
		await styleTools( `
			const canvasFrames = await waitFor( () => [ ...document.querySelectorAll( "label.check" ) ].find( ( label ) => label.textContent.trim() === "Canvas frames" ) );
			if ( !canvasFrames.querySelector( "input" ).checked ) canvasFrames.querySelector( "input" ).click();
			const performance = [ ...document.querySelectorAll( "label.check" ) ].find( ( label ) => label.textContent.trim() === "Measure performance" );
			if ( performance.querySelector( "input" ).checked ) performance.querySelector( "input" ).click();
			( await waitFor( () => byText( "button", "Start recording" ) ) ).click();
		` );
		await page.waitForTimeout( 300 );
		const { startedAt } = await recording();
		const live: Reading[] = [];
		for ( let index = 0; index < 5; index++ ) {
			await page.waitForTimeout( 330 );
			live.push( await inPanel<Reading>( readingScript( "document" ) ) );
		}
		await styleTools( `byText( "button", "Stop" ).click();` );
		await styleTools(
			`await waitFor( () => document.querySelector( 'input[aria-label="Recording position"]' ) );`
		);
		assert.equal( ( await recording() ).phase, "replay", "stopping enters replay" );
		const canvasTimes = [ live[1], live[3] ].map( ( sample ) =>
			Math.round( ( sample?.now ?? startedAt ) - startedAt )
		);
		const liveCanvas: number[][] = [];
		for ( const time of canvasTimes ) {
			await styleTools( `
				const slider = document.querySelector( 'input[aria-label="Recording position"]' );
				slider.value = ${time};
				slider.dispatchEvent( new Event( "input", { bubbles: true } ) );
				await new Promise( ( resolve ) => setTimeout( resolve, 250 ) );
			` );
			liveCanvas.push(
				await inPanel<number[]>(
					`return [ ...document.getElementById( "canvas" ).getContext( "2d" ).getImageData( 100, 60, 1, 1 ).data ];`
				)
			);
		}

		await styleTools( `
			byText( "button", "Save recording" ).click();
			await waitFor( () => /Saved to Library|Couldn't save/.test( document.body.innerText ), 30000 );
			if ( !/Saved to Library/.test( document.body.innerText ) ) throw new Error( "The recording wasn't saved" );
		` );
		assert.equal( ( await recording() ).phase, "replay", "saving keeps the page in replay" );

		const gallery = await page.context().newPage();
		await gallery.goto( `${extensionOrigin}/gallery/gallery.html` );
		const item = gallery.locator( ".libraryItem", { hasText: "Recording" } ).first();
		await item.waitFor();
		await item.locator( ".preview" ).click();
		await gallery.waitForSelector( "input[aria-label=\"Recording position\"]" );
		const entryUrl = gallery.url();

		assert.equal(
			await gallery.evaluate<number>( `${savedFrame}.scripts.length` ),
			0,
			"the saved page carries no scripts"
		);
		assert.equal(
			await gallery.evaluate<string | null>(
				`document.querySelector( ".recordingFrame" ).getAttribute( "sandbox" )`
			),
			"allow-same-origin",
			"the saved page can't run scripts"
		);
		const tickerTexts = () =>
			gallery.evaluate<number>(
				`${savedFrame}.getElementById( "ticker" ).childNodes.length`
			);
		await seekSaved( gallery, 0 );
		assert.equal(
			await tickerTexts(),
			1,
			"changes the page made while Stop was freezing it are recorded too"
		);
		for ( const sample of live ) await compareAt( gallery, sample, startedAt, "forwards" );
		for ( const sample of [ ...live ].reverse() ) {
			await compareAt( gallery, sample, startedAt, "backwards" );
		}
		for ( const [ index, time ] of canvasTimes.entries() ) {
			await seekSaved( gallery, time );
			const expected = liveCanvas[index] ?? [];
			const painted = await eventually(
				() => paintedCanvasPixel( gallery ),
				( pixel ) => channelsClose( pixel, expected )
			);
			assert.ok(
				channelsClose( painted, expected ),
				`the saved replay paints the recorded canvas frame at ${time} ms (${painted} vs ${expected})`
			);
		}

		await styleTools( `byText( "button", "Leave replay" ).click();` );
		await page.goto( "about:blank" );
		await reopenSavedRecording( gallery );
		assert.equal( gallery.url(), entryUrl, "the entry reopens from its own address" );
		const middle = live[2];
		if ( !middle ) throw new Error( "No middle sample" );
		await compareAt( gallery, middle, startedAt, "after the page has gone" );
	},
	"recording.html",
	120_000
);
