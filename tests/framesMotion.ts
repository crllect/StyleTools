import assert from "node:assert/strict";
import { loadedFrameAt } from "./frameRects.ts";
import { eventually, runTest, scrubRowScript } from "./harness.ts";

type Positions = { animation: number; clock: number };

const frameMs = 1000 / 60;
const cycleMs = 2000;
const readPositions = ( name: string ) =>
	`( {
		animation: document.getAnimations().find( ( animation ) => animation.animationName === ${
		JSON.stringify( name )
	} ).currentTime,
		clock: window.clock
	} )`;

const changeBetween = ( from: Positions, to: Positions ) => ( {
	animation: to.animation - from.animation,
	clock: to.clock - from.clock
} );

const assertMoved = ( from: Positions, to: Positions, expected: number, message: string ) => {
	const change = changeBetween( from, to );
	for ( const [ key, value ] of Object.entries( change ) ) {
		assert.ok(
			Math.abs( value - expected ) <= 1,
			`${message}: ${key} changed by ${value.toFixed( 2 )}ms`
		);
	}
};

await runTest(
	"framesMotion",
	async ( { page, settle, openStyleTools } ) => {
		const styleTools = await openStyleTools();
		const frame = await loadedFrameAt( page.mainFrame(), "#motion" );
		const inTop = () => page.evaluate<Positions>( readPositions( "topSlide" ) );
		const inFrame = () => frame.evaluate<Positions>( readPositions( "frameSlide" ) );
		const click = async ( selector: string ) => {
			await styleTools(
				`( await waitFor( () => document.querySelector( ${
					JSON.stringify( selector )
				} ) ) ).click();`
			);
			await settle();
		};
		const panelText = () =>
			styleTools<string>( `return document.body.innerText.replace( /\\s+/g, " " );` );

		await styleTools.view( "Motion" );
		assert.match(
			await eventually( panelText, ( text ) => /frameSlide/.test( text ) ),
			/frameSlide.*CSS animation/,
			"an animation inside a cross-origin frame is listed with the page's rows"
		);
		assert.match( await panelText(), /topSlide/, "next to the top page's own rows" );

		await click( "[aria-label='Tools'] button[aria-label='Pause']" );
		await page.waitForTimeout( 300 );
		const pausedTop = await inTop();
		const pausedFrame = await inFrame();
		const stepForward = () => click( "[aria-label='Step forward one frame']" );
		await stepForward();
		await page.waitForTimeout( 200 );
		const firstTop = await inTop();
		const firstFrame = await inFrame();
		for (
			const [ from, to, where ] of [
				[ pausedTop, firstTop, "the top page" ],
				[ pausedFrame, firstFrame, "the frame" ]
			] as const
		) {
			const moved = to.animation - from.animation;
			assert.ok(
				Math.abs( moved - frameMs ) <= 1,
				`the first step after Pause moves ${where}'s animation one frame (${
					moved.toFixed( 2 )
				}ms)`
			);
		}
		for ( let step = 0; step < 5; step++ ) await stepForward();
		await page.waitForTimeout( 200 );
		const steppedTop = await inTop();
		const steppedFrame = await inFrame();
		assertMoved( firstTop, steppedTop, 5 * frameMs, "five steps move the top page" );
		assertMoved( firstFrame, steppedFrame, 5 * frameMs, "and the frame by the same amount" );

		await styleTools( `
			const input = await waitFor( () => document.querySelector( '[aria-label="Scrub everything"]' ) );
			input.value = "500";
			input.dispatchEvent( new Event( "input", { bubbles: true } ) );
		` );
		await page.waitForTimeout( 300 );
		assertMoved( steppedTop, await inTop(), 500, "scrubbing everything moves the top page" );
		assertMoved( steppedFrame, await inFrame(), 500, "and the frame" );

		await styleTools( scrubRowScript( "frameSlide", 0.25 ) );
		await page.waitForTimeout( 300 );
		const scrubbedRow = ( await inFrame() ).animation % cycleMs;
		assert.ok(
			Math.abs( scrubbedRow - cycleMs * 0.25 ) <= 25,
			`scrubbing the frame's own row seeks its animation (${scrubbedRow.toFixed( 1 )}ms)`
		);

		const slider = await frame.evaluate<{ left: number; top: number }>(
			"( () => { const { left, top } = document.getElementById( 'slider' ).getBoundingClientRect(); return { left, top }; } )()"
		);
		await styleTools.view( "Inspect" );
		await page.mouse.click( 20 + slider.left + 10, 20 + slider.top + 10 );
		await settle();
		assert.match(
			await eventually( panelText, ( text ) => /Animations.*frameSlide/i.test( text ) ),
			/Animations.*frameSlide/i,
			"Inspect shows the Animations window for an element inside a frame"
		);
		await click( "[aria-label='Tools'] button[aria-label='Pause']" );
	},
	"frames-motion.html",
	90_000
);
