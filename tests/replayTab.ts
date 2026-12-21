import assert from "node:assert/strict";
import type { Page } from "playwright";
import { eventually, runTest } from "./harness.ts";

type Reading = {
	early: string;
	visibility: string;
	opacity: string;
	pulse: number;
	hover: string;
	scrollY: number;
	innerScrollTop: number;
};

const replayFrame = `document.querySelector( ".replayFrame" ).contentDocument`;

const readingScript = ( documentExpression: string ) => `
	const doc = ${documentExpression};
	const view = doc.defaultView;
	return {
		early: view.getComputedStyle( doc.getElementById( "early" ) ).visibility,
		visibility: view.getComputedStyle( doc.getElementById( "delayed" ) ).visibility,
		opacity: view.getComputedStyle( doc.getElementById( "delayed" ) ).opacity,
		pulse: Number( view.getComputedStyle( doc.getElementById( "pulse" ) ).opacity ),
		hover: view.getComputedStyle( doc.getElementById( "hoverBox" ) ).backgroundColor,
		scrollY: view.scrollY,
		innerScrollTop: doc.getElementById( "scroller" ).scrollTop
	};
`;

const readReplay = ( replay: Page ) =>
	replay.evaluate<Reading>( `( () => { ${readingScript( replayFrame )} } )()` );

const seekReplay = async ( replay: Page, time: number ) => {
	await replay.evaluate( `( () => {
		const slider = document.querySelector( 'input[aria-label="Recording position"]' );
		slider.value = ${time};
		slider.dispatchEvent( new Event( "input", { bubbles: true } ) );
		return 0;
	} )()` );
	await replay.waitForTimeout( 150 );
};

const channelsOf = ( color: string ) =>
	( color.match( /\d+(\.\d+)?/g ) ?? [] ).slice( 0, 3 ).map( Number );

const positionOf = ( replay: Page ) =>
	replay.evaluate<number>(
		`Number( document.querySelector( 'input[aria-label="Recording position"]' ).value )`
	);

const pressButton = async ( replay: Page, text: string ) => {
	await replay.evaluate( `( () => {
		const button = [ ...document.querySelectorAll( "button" ) ].find( ( candidate ) => candidate.textContent.trim() === ${
		JSON.stringify( text )
	} );
		if ( !button ) throw new Error( "No button " + ${JSON.stringify( text )} );
		button.click();
		return 0;
	} )()` );
};

await runTest(
	"replayTab",
	async ( { page, openStyleTools, extensionOrigin } ) => {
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
		await styleTools( `
			const performance = await waitFor( () => [ ...document.querySelectorAll( "label.check" ) ].find( ( label ) => label.textContent.trim() === "Measure performance" ) );
			if ( performance.querySelector( "input" ).checked ) performance.querySelector( "input" ).click();
			( await waitFor( () => byText( "button", "Start recording" ) ) ).click();
		` );
		await page.waitForTimeout( 300 );
		const { startedAt } = await recording();
		await page.waitForTimeout( 150 );
		await page.evaluate( `( () => {
			const delayed = document.getElementById( "delayed" );
			window.delayedLoadedAt = null;
			delayed.addEventListener( "load", () => {
				window.delayedLoadedAt = performance.now();
			} );
			delayed.src = "assets/tile.png?delay=600";
			return 0;
		} )()` );
		await page.hover( "#hoverBox" );
		await page.waitForTimeout( 300 );
		const hoveredAt = await page.evaluate<number>( "performance.now()" ) - startedAt;
		await page.mouse.move( 5, 700 );
		await page.waitForTimeout( 100 );
		await page.evaluate( `( () => {
			window.scrollTo( 0, 600 );
			document.getElementById( "scroller" ).scrollTop = 500;
			return 0;
		} )()` );
		await page.waitForTimeout( 250 );
		const scrolledAt = await page.evaluate<number>( "performance.now()" ) - startedAt;
		const loadedAt = await eventually(
			() => page.evaluate<number | null>( "window.delayedLoadedAt" ),
			( value ) => value !== null,
			10_000
		);
		if ( loadedAt === null ) throw new Error( "The delayed image never loaded" );
		const imageAt = loadedAt - startedAt;
		assert.ok( imageAt > 500, `the delayed image loads after the start (${imageAt} ms)` );
		await page.waitForTimeout( 150 );
		await styleTools( `byText( "button", "Stop" ).click();` );
		await styleTools(
			`await waitFor( () => document.querySelector( 'input[aria-label="Recording position"]' ) );`
		);
		const opened = page.context().waitForEvent( "page", { timeout: 60_000 } );
		await styleTools( `
			( await waitFor( () => byText( "button", "Open in a new tab" ) ) ).click();
		` );
		const replay = await opened;
		await replay.waitForURL( /\/pages\/replay\/replay\.html#entry\// );
		assert.ok(
			replay.url().includes( "/pages/replay/replay.html#entry/" ),
			`the Record view opens the replay page (${replay.url()})`
		);
		await replay.waitForSelector( "input[aria-label=\"Recording position\"]" );
		await replay.waitForSelector( ".replayFrame" );
		await eventually(
			() =>
				replay.evaluate<boolean>(
					`Boolean( ${replayFrame}?.getElementById( "delayed" ) )`
				),
			Boolean,
			10_000
		);
		assert.equal(
			await replay.evaluate<string | null>(
				`document.querySelector( ".replayFrame" ).getAttribute( "sandbox" )`
			),
			"allow-same-origin",
			"the replay page can't run scripts from the recording"
		);
		assert.equal(
			await replay.evaluate<number>( `${replayFrame}.scripts.length` ),
			0,
			"the rebuilt page carries no scripts"
		);

		await seekReplay( replay, 0 );
		const atStart = await readReplay( replay );
		assert.equal(
			atStart.early,
			"visible",
			"an image already loaded at the start shows at 0 ms"
		);
		assert.equal( atStart.visibility, "hidden", "a delayed image is hidden at 0 ms" );
		assert.equal( atStart.opacity, "1" );
		assert.equal( atStart.hover, "rgb(220, 220, 220)", "nothing is hovered at 0 ms" );
		assert.equal( atStart.scrollY, 0, "the window isn't scrolled at 0 ms" );
		assert.equal( atStart.innerScrollTop, 0, "the inner scroller isn't scrolled at 0 ms" );

		await seekReplay( replay, Math.max( 0, Math.round( imageAt ) - 60 ) );
		const beforeImage = await readReplay( replay );
		assert.equal(
			beforeImage.visibility,
			"hidden",
			`the delayed image stays hidden before ${imageAt.toFixed( 1 )} ms`
		);

		await seekReplay( replay, Math.round( hoveredAt ) );
		const hovered = await readReplay( replay );
		const [ hoverRed = 255, hoverGreen = 0 ] = channelsOf( hovered.hover );
		assert.ok(
			hoverRed < 60 && hoverGreen > 100,
			`the hovered element replays its hover animation at ${
				hoveredAt.toFixed( 1 )
			} ms (${hovered.hover})`
		);

		await seekReplay( replay, Math.round( scrolledAt ) );
		const scrolled = await readReplay( replay );
		assert.ok(
			Math.abs( scrolled.scrollY - 600 ) < 2,
			`the window scroll replays at ${scrolledAt.toFixed( 1 )} ms (${scrolled.scrollY})`
		);
		assert.equal(
			scrolled.innerScrollTop,
			500,
			`the inner scroller replays at ${scrolledAt.toFixed( 1 )} ms`
		);

		await seekReplay( replay, Math.ceil( imageAt ) + 60 );
		const afterImage = await readReplay( replay );
		assert.equal(
			afterImage.visibility,
			"visible",
			`the delayed image shows after ${imageAt.toFixed( 1 )} ms`
		);
		assert.equal( afterImage.opacity, "1" );

		await seekReplay( replay, 0 );
		const pulseAtStart = ( await readReplay( replay ) ).pulse;
		await seekReplay( replay, 600 );
		const pulseLater = await readReplay( replay );
		assert.ok(
			Math.abs( pulseLater.pulse - pulseAtStart ) > 0.05,
			`the CSS animation is seeked (${pulseAtStart} at 0 ms, ${pulseLater.pulse} at 600 ms)`
		);
		await replay.waitForTimeout( 300 );
		assert.equal(
			( await readReplay( replay ) ).pulse,
			pulseLater.pulse,
			"the CSS animation stays paused between seeks"
		);

		await seekReplay( replay, 0 );
		assert.equal(
			( await readReplay( replay ) ).pulse,
			pulseAtStart,
			"seeking back restores the animation's earlier time"
		);

		const beforeForward = await positionOf( replay );
		await pressButton( replay, "Forward" );
		await replay.waitForTimeout( 500 );
		const played = await replay.evaluate<{
			position: number;
			pressed: string | null;
		}>( `( () => {
			const button = [ ...document.querySelectorAll( "button" ) ].find( ( candidate ) => candidate.textContent.trim() === "Forward" );
			return {
				position: Number( document.querySelector( 'input[aria-label="Recording position"]' ).value ),
				pressed: button.getAttribute( "aria-pressed" )
			};
		} )()` );
		assert.ok(
			played.position > beforeForward + 200,
			`Forward advances the timeline (${beforeForward} -> ${played.position})`
		);
		assert.equal( played.pressed, "true", "Forward shows as pressed while playing" );
		await pressButton( replay, "Back" );
		await replay.waitForTimeout( 400 );
		const afterBack = await positionOf( replay );
		assert.ok(
			afterBack < played.position - 100,
			`Back plays the timeline backwards (${played.position} -> ${afterBack})`
		);
		await pressButton( replay, "Back" );
		const paused = await positionOf( replay );
		await replay.waitForTimeout( 250 );
		assert.ok(
			Math.abs( ( await positionOf( replay ) ) - paused ) < 1,
			"pressing Back again pauses the timeline"
		);

		const entryId = decodeURIComponent( replay.url().split( "#entry/" )[1] ?? "" );
		assert.ok( entryId.length > 0 );
		const gallery = await page.context().newPage();
		await gallery.goto( `${extensionOrigin}/gallery/gallery.html` );
		const item = gallery.locator( ".libraryItem", { hasText: "Recording" } ).first();
		await item.waitFor();
		await item.locator( ".preview" ).click();
		await gallery.waitForSelector( "input[aria-label=\"Recording position\"]" );
		const fromLibrary = page.context().waitForEvent( "page", { timeout: 30_000 } );
		await gallery.locator( "button", { hasText: "Open in a new tab" } ).first().click();
		const libraryReplay = await fromLibrary;
		await libraryReplay.waitForURL( `**/pages/replay/replay.html#entry/${entryId}` );
		assert.ok(
			libraryReplay.url().endsWith( `#entry/${entryId}` ),
			`the Library opens the same entry in a new tab (${libraryReplay.url()})`
		);
	},
	"recording-delayed.html",
	120_000
);
