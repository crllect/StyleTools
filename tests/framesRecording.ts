import assert from "node:assert/strict";
import { loadedFrameAt } from "./frameRects.ts";
import { eventually, runTest } from "./harness.ts";

type FrameReading = {
	epoch: number;
	scrolledAt: number;
	counter: string;
	scrollTop: number;
	time: number;
};

const sampleCount = 6;
const sampleEveryMs = 330;
const cycleMs = 2000;
const timeToleranceMs = 40;
const replaySettleMs = 500;
const scrollStep = 20;
const scrollEventLagMs = 34;

const readFrame = `( {
	epoch: performance.timeOrigin + performance.now(),
	scrolledAt: window.scrolledAt,
	counter: document.getElementById( "counter" ).textContent,
	scrollTop: document.getElementById( "scroller" ).scrollTop,
	time: document.getAnimations().find( ( animation ) => animation.animationName === "framePulse" ).currentTime
} )`;

const recordableScrolls = ( { epoch, scrolledAt, scrollTop }: FrameReading ) =>
	epoch - scrolledAt < scrollEventLagMs ? [ scrollTop, scrollTop - scrollStep ] : [ scrollTop ];

const cycleDistance = ( first: number, second: number ) => {
	const difference = Math.abs( first - second ) % cycleMs;
	return Math.min( difference, cycleMs - difference );
};

await runTest(
	"framesRecording",
	async ( { page, openStyleTools } ) => {
		const styleTools = await openStyleTools();
		const frame = await loadedFrameAt( page.mainFrame(), "#recorded" );
		const survivor = await frame.evaluate<number>( "window.survivor" );
		const read = () => frame.evaluate<FrameReading>( readFrame );
		const recording = () =>
			styleTools<{ phase: string; startedAt: number; duration: number }>( `
				const snapshot = await chrome.runtime.sendMessage( {
					type: "motionSnapshot",
					tabId: chrome.devtools.inspectedWindow.tabId,
					scope: "page"
				} );
				return snapshot.recording;
			` );
		const seek = ( time: number ) =>
			styleTools( `
				const slider = await waitFor( () => document.querySelector( 'input[aria-label="Recording position"]' ) );
				slider.value = ${time};
				slider.dispatchEvent( new Event( "input", { bubbles: true } ) );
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
		const live: FrameReading[] = [];
		for ( let index = 0; index < sampleCount; index++ ) {
			await page.waitForTimeout( sampleEveryMs );
			live.push( await read() );
		}
		await styleTools( `byText( "button", "Stop" ).click();` );
		await styleTools(
			`await waitFor( () => document.querySelector( 'input[aria-label="Recording position"]' ) );`
		);
		assert.equal(
			await eventually(
				async () => ( await recording() ).phase,
				( phase ) => phase === "replay"
			),
			"replay"
		);

		for ( const sample of [ ...live, ...[ ...live ].reverse() ] ) {
			const at = Math.round( sample.epoch - topStart );
			await seek( at );
			await page.waitForTimeout( replaySettleMs );
			const replayed = await read();
			assert.equal( replayed.counter, sample.counter, `the frame's text at ${at} ms` );
			assert.ok(
				recordableScrolls( sample ).includes( replayed.scrollTop ),
				`the frame's inner scroll at ${at} ms: ${replayed.scrollTop} vs ${sample.scrollTop}`
			);
			assert.ok(
				cycleDistance( replayed.time, sample.time ) <= timeToleranceMs,
				`the frame's animation at ${at} ms: ${replayed.time} vs ${sample.time}`
			);
		}

		await styleTools( `byText( "button", "Leave replay" ).click();` );
		assert.equal(
			await eventually(
				async () => ( await recording() ).phase,
				( phase ) => phase === "idle"
			),
			"idle"
		);
		const resumed = await read();
		await page.waitForTimeout( 600 );
		assert.ok(
			Number( ( await read() ).counter ) > Number( resumed.counter ),
			"the frame runs on after leaving replay"
		);
		assert.equal(
			await frame.evaluate<number>( "window.survivor" ),
			survivor,
			"the frame was never reloaded"
		);
	},
	"frames-recording.html",
	90_000
);
