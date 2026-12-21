import assert from "node:assert/strict";
import type { Page } from "playwright";
import { eventually, runTest } from "./harness.ts";

type ColorDescription = {
	oklch: { lightness: number; chroma: number; hue: number };
	hsl: { hue: number; saturation: number; lightness: number };
};

type PixelEdges = { width: number; height: number; segments: number[] };

type WorkerRun = { result: number[]; elapsedMs: number };

const extensionName = "StyleTools";
const valuesPerSegment = 4;
const colorCount = 8192;
const clusterThreshold = 0.03;
const offscreenIdleWaitMs = 30_000;
const testColors = [ [ 255, 0, 0 ], [ 0, 128, 255 ], [ 18, 52, 86 ] ];

const isolatedWorldOf = async ( page: Page ) => {
	const session = await page.context().newCDPSession( page );
	const { frameTree } = await session.send( "Page.getFrameTree" );
	let contextId: number | null = null;
	session.on( "Runtime.executionContextCreated", ( { context } ) => {
		if ( context.name === extensionName && context.auxData?.frameId === frameTree.frame.id ) {
			contextId = context.id;
		}
	} );
	await session.send( "Runtime.enable" );
	return async <Result>( expression: string ) => {
		if ( contextId === null ) throw new Error( "No StyleTools world in the page" );
		const { result, exceptionDetails } = await session.send( "Runtime.evaluate", {
			expression,
			contextId,
			awaitPromise: true,
			returnByValue: true
		} );
		if ( exceptionDetails ) throw new Error( JSON.stringify( exceptionDetails ) );
		return result.value as Result;
	};
};

const timed = async <Result>( run: () => Promise<Result> ) => {
	const start = performance.now();
	const result = await run();
	return { result, elapsedMs: Math.round( performance.now() - start ) };
};

const workerJob = ( job: string, request: object ) => `
	const worker = new Worker( chrome.runtime.getURL( "worker/engine.js" ) );
	const run = () => new Promise( ( resolve, reject ) => {
		worker.addEventListener( "message", ( { data } ) => data.error ? reject( new Error( data.error ) ) : resolve( data.result ), { once: true } );
		worker.postMessage( { id: 1, job: ${JSON.stringify( job )}, request: ${
	JSON.stringify( request )
} } );
	} );
	await run();
	const start = performance.now();
	const result = await run();
	const elapsedMs = Math.round( performance.now() - start );
	worker.terminate();
	return { result, elapsedMs };
`;

const manyColors = Array.from(
	{ length: colorCount },
	( _unused, index ) => [ index % 256, ( index * 7 ) % 256, ( index * 13 ) % 256 ]
);

await runTest(
	"engineWorker",
	async ( { page, worker, settle, openStyleTools, closeDevtools } ) => {
		const styleTools = await openStyleTools();
		const inPageWorld = await isolatedWorldOf( page );
		const ask = <Result>( request: object ) =>
			inPageWorld<Result | null>(
				`chrome.runtime.sendMessage( ${JSON.stringify( request )} )`
			);
		const offscreenDocuments = () =>
			worker.evaluate<number>(
				`chrome.runtime.getContexts( { contextTypes: [ "OFFSCREEN_DOCUMENT" ] } ).then( ( contexts ) => contexts.length )`
			);

		const viaPanel = await timed( () =>
			ask<ColorDescription[]>( { type: "describeColors", colors: testColors } )
		);
		const red = viaPanel.result?.[0];
		assert.ok( red, "the page gets color descriptions through the panel's worker" );
		assert.ok( Math.abs( red.oklch.hue - 29.23 ) < 0.1, `red's OKLCH hue (${red.oklch.hue})` );
		assert.ok( Math.abs( red.hsl.hue ) < 0.01, `red's HSL hue (${red.hsl.hue})` );
		assert.equal(
			await offscreenDocuments(),
			0,
			"no offscreen document while a DevTools page serves the engine"
		);

		await ask( { type: "capturePixels" } );
		const edgesViaPanel = await timed( () => ask<PixelEdges>( { type: "pixelEdges" } ) );
		const edges = edgesViaPanel.result;
		assert.ok( edges && edges.width > 0 && edges.height > 0, "pixel edges come back sized" );
		assert.ok( edges.segments.length > 0, "the fixture has pixel edges" );
		assert.equal( edges.segments.length % valuesPerSegment, 0, "segments are whole" );

		const clustered = await styleTools<WorkerRun>(
			workerJob( "clusterColors", { colors: manyColors, threshold: clusterThreshold } )
		);
		assert.equal( clustered.result.length, colorCount, "every color gets a representative" );
		assert.ok(
			clustered.result.every( ( representative, index ) => representative <= index ),
			"representatives point at an earlier or the same color"
		);
		const described = await styleTools<WorkerRun>(
			workerJob( "describeColors", { colors: manyColors } )
		);
		assert.equal( described.result.length, colorCount, "8192 colors are described" );
		const contrast = await styleTools<{ result: { wcag: number; apca: number } }>(
			workerJob( "measureContrast", { text: [ 0, 0, 0 ], background: [ 255, 255, 255 ] } )
		);
		assert.ok( Math.abs( contrast.result.wcag - 21 ) < 0.01, "black on white is 21:1" );

		await closeDevtools();
		await settle();
		const viaOffscreen = await timed( () =>
			ask<ColorDescription[]>( { type: "describeColors", colors: testColors } )
		);
		assert.deepEqual(
			viaOffscreen.result,
			viaPanel.result,
			"the offscreen worker describes colors the same with DevTools closed"
		);
		assert.equal(
			await offscreenDocuments(),
			1,
			"an offscreen document serves the engine with DevTools closed"
		);
		const edgesViaOffscreen = await timed( () => ask<PixelEdges>( { type: "pixelEdges" } ) );
		assert.deepEqual(
			edgesViaOffscreen.result,
			edges,
			"the offscreen worker finds the same pixel edges"
		);

		console.log(
			`engine timings: describeColors ${viaPanel.elapsedMs}ms panel, ${viaOffscreen.elapsedMs}ms offscreen (first, with startup); pixelEdges ${edgesViaPanel.elapsedMs}ms panel, ${edgesViaOffscreen.elapsedMs}ms offscreen; in the worker clusterColors(${colorCount}) ${clustered.elapsedMs}ms, describeColors(${colorCount}) ${described.elapsedMs}ms`
		);

		assert.equal(
			await eventually( offscreenDocuments, ( count ) => count === 0, offscreenIdleWaitMs ),
			0,
			"the idle offscreen document closes"
		);
	},
	"page.html",
	90_000
);
