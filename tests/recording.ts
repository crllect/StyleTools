import assert from "node:assert/strict";
import { eventually, runTest } from "./harness.ts";

type Reading = {
	now: number;
	opacity: number;
	x: number;
	open: boolean;
	counter: string;
	video: number;
};

await runTest(
	"recording",
	async ( { page, inPanel, openStyleTools } ) => {
		const styleTools = await openStyleTools();
		await styleTools.view( "Record" );
		await page.waitForTimeout( 1200 );
		const read = () =>
			inPanel<Reading>( `
				const slide = document.getElementById( "slide" );
				return {
					now: performance.now(),
					opacity: Number( getComputedStyle( document.getElementById( "pulse" ) ).opacity ),
					x: new DOMMatrix( getComputedStyle( slide ).transform ).m41,
					open: document.getElementById( "menu" ).classList.contains( "open" ),
					counter: document.getElementById( "counter" ).textContent,
					video: document.getElementById( "video" ).currentTime
				};
			` );
		const recording = () =>
			styleTools<{ phase: string; startedAt: number; position: number; duration: number }>( `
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
				await new Promise( ( resolve ) => setTimeout( resolve, 250 ) );
			` );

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
		for ( let index = 0; index < 6; index++ ) {
			await page.waitForTimeout( 330 );
			live.push( await read() );
		}
		const beforeInput = ( await read() ).now;
		await inPanel( `
			const hoverMe = document.getElementById( "hoverMe" );
			globalThis.hoverSamples = [];
			globalThis.hoverSampler = setInterval( () => {
				globalThis.hoverSamples.push( { now: performance.now(), color: getComputedStyle( hoverMe ).backgroundColor } );
			}, 16 );
		` );
		await page.click( "#field" );
		await page.keyboard.type( "abc" );
		await page.hover( "#hoverMe" );
		await page.waitForTimeout( 300 );
		const hoverSamples = await inPanel<{ now: number; color: string }[]>( `
			clearInterval( globalThis.hoverSampler );
			return globalThis.hoverSamples;
		` );
		await page.mouse.move( 5, 700 );
		await page.waitForTimeout( 200 );
		await styleTools( `byText( "button", "Stop" ).click();` );
		await styleTools(
			`await waitFor( () => document.querySelector( 'input[aria-label="Recording position"]' ) );`
		);
		assert.equal( ( await recording() ).phase, "replay", "stopping a profile enters replay" );

		const discreteState = ( reading: Reading ) => `${reading.open}|${reading.counter}`;
		const compare = async ( sample: Reading, direction: string ) => {
			const exact = sample.now - startedAt;
			const nearest = Math.round( exact );
			const other = nearest === Math.floor( exact )
				? Math.ceil( exact )
				: Math.floor( exact );
			await seek( nearest );
			let replayed = await read();
			if ( discreteState( replayed ) !== discreteState( sample ) && other !== nearest ) {
				await seek( other );
				replayed = await read();
			}
			const at = `${direction} at ${exact.toFixed( 1 )} ms`;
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
			assert.ok(
				Math.abs( replayed.video - sample.video ) < 0.08,
				`video ${at}: ${replayed.video} vs ${sample.video}`
			);
		};
		for ( const sample of live ) await compare( sample, "forwards" );
		for ( const sample of [ ...live ].reverse() ) await compare( sample, "backwards" );

		const canvasPixel = () =>
			inPanel<number[]>( `
				const canvas = document.getElementById( "canvas" );
				return [ ...canvas.getContext( "2d" ).getImageData( 100, 60, 1, 1 ).data ];
			` );
		await seek( Math.round( ( live.at( -1 )?.now ?? 0 ) - startedAt ) );
		const late = await canvasPixel();
		await seek( Math.round( ( live[0]?.now ?? 0 ) - startedAt ) );
		const early = await canvasPixel();
		assert.notDeepEqual(
			early,
			late,
			"recorded canvas frames are drawn into the page's own canvas"
		);
		assert.equal(
			await inPanel<number>( `
				const overlay = panel.querySelector( "canvas.overlay" );
				const scale = overlay.width / overlay.clientWidth;
				const box = document.getElementById( "canvas" ).getBoundingClientRect();
				return overlay.getContext( "2d" ).getImageData( ( box.left + 100 ) * scale, ( box.top + 60 ) * scale, 1, 1 ).data[3];
			` ),
			0,
			"and not painted over the page on our overlay"
		);

		const interaction = () =>
			page.evaluate<[ string, string ]>( `[
				document.getElementById( "field" ).value,
				getComputedStyle( document.getElementById( "hoverMe" ) ).backgroundColor
			]` );
		const interactionIs = ( expected: [ string, string ] ) =>
			eventually( interaction, ( found ) => found.join() === expected.join() );
		await seek( Math.round( beforeInput - startedAt ) );
		assert.deepEqual(
			await interactionIs( [ "", "rgb(200, 200, 200)" ] ),
			[ "", "rgb(200, 200, 200)" ],
			"before typing and hovering, replay shows neither"
		);
		const hoveredRuns = hoverSamples.reduce<{ now: number; color: string }[][]>(
			( runs, sample ) => {
				const run = runs.at( -1 );
				if ( sample.color !== "rgb(0, 128, 0)" ) {
					return run?.length === 0 ? runs : [ ...runs, [] ];
				}
				run?.push( sample );
				return runs;
			},
			[ [] ]
		);
		const hoveredRun = hoveredRuns.reduce( ( longest, run ) =>
			run.length > longest.length ? run : longest
		);
		assert.ok( hoveredRun.length >= 3, "the page showed the hover while recording" );
		const hoveredAt = hoveredRun[Math.floor( hoveredRun.length / 2 )]?.now ?? 0;
		await seek( Math.round( hoveredAt - startedAt ) );
		assert.deepEqual(
			await interactionIs( [ "abc", "rgb(0, 128, 0)" ] ),
			[ "abc", "rgb(0, 128, 0)" ],
			"while the page showed the hover, the typed text and the hover state are back"
		);

		const middle = live[2];
		if ( !middle ) throw new Error( "No middle sample" );
		await seek( Math.round( middle.now - startedAt ) );
		await styleTools.view( "Inspect" );
		await styleTools(
			`chrome.devtools.inspectedWindow.eval( "inspect( document.getElementById( 'pulse' ) )" );`
		);
		const inspected = await styleTools<string>( `
			for ( let attempt = 0; attempt < 60 && !/Opacity\\s*[\\d.]+/.test( document.body.innerText ); attempt++ ) {
				await new Promise( ( resolve ) => setTimeout( resolve, 50 ) );
			}
			if ( !/Opacity\\s*[\\d.]+/.test( document.body.innerText ) ) throw new Error( document.body.innerText.slice( 0, 400 ) );
			return /Opacity\\s*([\\d.]+)/.exec( document.body.innerText )[1];
		` );
		assert.ok(
			Math.abs( Number( inspected ) - middle.opacity ) <= 0.05,
			`Inspect reads the recorded value (${inspected} vs ${middle.opacity})`
		);
		await styleTools.view( "Record" );

		await seek( 0 );
		await styleTools( `
			byText( "[aria-label='Replay speed'] button", "0.25×" ).click();
			byText( "button", "Forward" ).click();
		` );
		await page.waitForTimeout( 800 );
		const forward = ( await recording() ).position;
		assert.ok(
			forward > 120 && forward < 320,
			`0.25× forward moves about a quarter as fast (${forward} ms)`
		);
		await styleTools( `byText( "button", "Back" ).click();` );
		await page.waitForTimeout( 400 );
		const back = ( await recording() ).position;
		assert.ok( back < forward - 40, `and backwards (${forward} → ${back} ms)` );

		await page.evaluate( "window.scrollTo( 0, 2000 )" );
		await page.waitForTimeout( 300 );
		assert.equal(
			await page.evaluate<number>( "window.sightings" ),
			0,
			"the page's intersection observers wait while replay holds the page"
		);
		await page.evaluate( "window.scrollTo( 0, 0 )" );
		await styleTools( `byText( "button", "Leave replay" ).click();` );
		const before = ( await read() ).counter;
		const counterAfter = async () => ( await read() ).counter;
		assert.notEqual(
			await eventually( counterAfter, ( counter ) => counter !== before ),
			before,
			"leaving replay resumes the page"
		);

		const channelsOf = ( color: string ) =>
			( color.match( /\d+(\.\d+)?/g ) ?? [] ).slice( 0, 3 ).map( Number );
		const isPartlyGreen = ( color: string ) => {
			const [ red = 0 ] = channelsOf( color );
			return red > 10 && red < 190;
		};
		const sweepColors = () =>
			page.evaluate<string[]>(
				`[ ...document.querySelectorAll( ".sweepBox" ) ].map( ( box ) => getComputedStyle( box ).backgroundColor )`
			);
		const sweepRow = await page.evaluate<{ left: number; right: number; y: number }>( `( () => {
			const boxes = [ ...document.querySelectorAll( ".sweepBox" ) ].map( ( box ) => box.getBoundingClientRect() );
			return { left: boxes[0].left - 20, right: boxes.at( -1 ).right + 20, y: boxes[0].top + boxes[0].height / 2 };
		} )()` );
		await page.mouse.move( sweepRow.left, sweepRow.y );
		await styleTools(
			`( await waitFor( () => byText( "button", "Start recording" ) ) ).click();`
		);
		await page.waitForTimeout( 300 );
		const sweepStartedAt = ( await recording() ).startedAt;
		await inPanel( `
			const boxes = [ ...document.querySelectorAll( ".sweepBox" ) ];
			globalThis.sweepSamples = [];
			globalThis.sweepSampler = setInterval( () => {
				globalThis.sweepSamples.push( {
					now: performance.now(),
					colors: boxes.map( ( box ) => getComputedStyle( box ).backgroundColor )
				} );
			}, 100 );
		` );
		const sweepSteps = 30;
		for ( let step = 1; step <= sweepSteps; step++ ) {
			const x = sweepRow.left + ( sweepRow.right - sweepRow.left ) * step / sweepSteps;
			await page.mouse.move( x, sweepRow.y );
			await page.waitForTimeout( 25 );
		}
		await page.waitForTimeout( 800 );
		const sweepSamples = await inPanel<{ now: number; colors: string[] }[]>( `
			clearInterval( globalThis.sweepSampler );
			return globalThis.sweepSamples;
		` );
		await styleTools( `byText( "button", "Stop" ).click();` );
		await styleTools(
			`await waitFor( () => document.querySelector( 'input[aria-label="Recording position"]' ) );`
		);
		assert.ok(
			sweepSamples.some( ( sample ) => sample.colors.filter( isPartlyGreen ).length >= 3 ),
			"the sweep fades several boxes at the same moment"
		);
		const shuffled = sweepSamples
			.map( ( sample, index ) => ( { sample, key: ( index * 37 + 11 ) % 101 } ) )
			.sort( ( first, second ) => first.key - second.key )
			.map( ( { sample } ) => sample );
		const replaysLive = ( color: string, liveColor: string ) => {
			const live = channelsOf( liveColor );
			return channelsOf( color ).every( ( channel, part ) =>
				Math.abs( channel - ( live[part] ?? 0 ) ) <= 12
			);
		};
		for ( const sample of shuffled ) {
			const exact = sample.now - sweepStartedAt;
			const nearest = Math.round( exact );
			const other = nearest > exact ? Math.floor( exact ) : Math.ceil( exact );
			let at = nearest;
			await seek( at );
			let replayed = await sweepColors();
			const isReplayedLive = () =>
				replayed.every( ( color, index ) =>
					replaysLive( color, sample.colors[index] ?? "" )
				);
			if ( !isReplayedLive() && other !== nearest ) {
				at = other;
				await seek( at );
				replayed = await sweepColors();
			}
			replayed.forEach( ( color, index ) =>
				assert.ok(
					replaysLive( color, sample.colors[index] ?? "" ),
					`box ${index} at ${at} ms replays ${color}, live was ${sample.colors[index]}`
				)
			);
		}
		await seek( ( await recording() ).duration );
		assert.ok(
			( await sweepColors() ).every( ( color ) =>
				!isPartlyGreen( color ) && channelsOf( color )[0] === 200
			),
			"after the pointer has left the row, replay hovers none of its boxes"
		);
		await styleTools( `byText( "button", "Leave replay" ).click();` );
	},
	"recording.html",
	120_000
);
