import assert from "node:assert/strict";
import type { TestSession } from "./harness.ts";
import { runTest } from "./harness.ts";

type Point = { x: number; y: number };

type MeasureEntry = {
	isSelected: boolean;
	points: { label: string; x: number; y: number }[];
};

type Pixel = number[];

const isPixelsColor = ( [ red = 0, green = 0, blue = 0 ]: Pixel ) =>
	red > 120 && red < 210 && green < 130 && blue > 200;

const measureTools = async ( session: TestSession ) => {
	const { page, settle, inPanel, openStyleTools } = session;
	const styleTools = await openStyleTools();
	await styleTools.view( "Measure" );
	await page.keyboard.press( "m" );
	await settle();
	await inPanel( `await waitFor( () => window.styleTools.hasPixels(), 5000 );` );

	const selectedPoints = async () => {
		await page.waitForTimeout( 100 );
		const state = await styleTools<{ measurements: MeasureEntry[] } | null>(
			`return chrome.runtime.sendMessage( { type: "toolState", tabId: chrome.devtools.inspectedWindow.tabId, tool: "Ruler" } );`
		);
		const selected = state?.measurements.find( ( entry ) => entry.isSelected );
		if ( !selected ) throw new Error( "No selected measurement" );
		return Object.fromEntries(
			selected.points.map( ( { label, x, y } ) => [ label, { x, y } ] )
		) as Record<string, Point>;
	};

	const click = ( selector: string, text: string ) =>
		styleTools(
			`( await waitFor( () => byText( ${JSON.stringify( selector )}, ${
				JSON.stringify( text )
			} ) ) ).click();`
		);

	const overlayLine = ( axis: "column" | "row", at: number, along: number, reach: number ) =>
		inPanel<Pixel[]>( `
			const canvas = panel.querySelector( "canvas.overlay" );
			const scale = canvas.width / canvas.clientWidth;
			const context = canvas.getContext( "2d" );
			const pixels = [];
			for ( let offset = -${reach}; offset <= ${reach}; offset++ ) {
				const position = Math.round( ${at} ) + offset;
				const [ x, y ] = ${
			axis === "column"
		} ? [ position, ${along} ] : [ ${along}, position ];
				pixels.push( [ ...context.getImageData( Math.floor( x * scale ), Math.floor( y * scale ), 1, 1 ).data ] );
			}
			return pixels;
		` );

	return { styleTools, selectedPoints, click, overlayLine };
};

await runTest(
	"measureMovingCanvas",
	async ( session ) => {
		const { page, inPanel, settle } = session;
		const measure = await measureTools( session );
		await page.waitForTimeout( 800 );
		await page.evaluate( "window.stopSquares( 400 )" );
		for ( const [ name, top ] of [ [ "2D canvas", 0 ], [ "WebGL canvas", 320 ] ] as const ) {
			await page.mouse.move( 397, top + 150 );
			await page.mouse.move( 397, top + 151 );
			await settle();
			const guide = await measure.overlayLine( "column", 400, top + 40, 1 );
			assert.ok(
				guide.some( isPixelsColor ),
				`the ${name} is snapped at its current frame (${JSON.stringify( guide )})`
			);
		}

		await inPanel( `
			window.overlayHiddenFrames = [];
			const until = performance.now() + 1500;
			const record = () => {
				const canvas = panel.querySelector( "canvas.overlay" );
				window.overlayHiddenFrames.push( getComputedStyle( canvas ).visibility === "hidden" );
				if ( performance.now() < until ) requestAnimationFrame( record );
			};
			requestAnimationFrame( record );
			return true;
		` );
		await page.mouse.move( 50, 50 );
		await page.mouse.down();
		for ( let step = 1; step <= 20; step++ ) {
			await page.mouse.move( 50 + step * 15, 50 + step * 10 );
			await page.waitForTimeout( 60 );
		}
		await page.mouse.up();
		await page.waitForTimeout( 400 );
		const hiddenFrames = await inPanel<boolean[]>( `return window.overlayHiddenFrames;` );
		assert.equal(
			hiddenFrames.filter( Boolean ).length,
			0,
			"measurements never blink while dragging over a moving canvas"
		);
	},
	"moving-canvas.html"
);

await runTest(
	"measureCurves",
	async ( session ) => {
		const { drag, page, settle } = session;
		const measure = await measureTools( session );
		const center = { x: 300, y: 300 };
		const radius = 80;

		await measure.click( "button", "line" );
		for ( let step = 0; step < 10; step++ ) {
			const angle = ( step / 10 ) * Math.PI * 2 + 0.2;
			const outside = {
				x: Math.round( center.x + Math.cos( angle ) * ( radius + 4 ) ),
				y: Math.round( center.y + Math.sin( angle ) * ( radius + 4 ) )
			};
			await drag( [ center.x, center.y ], [ outside.x, outside.y ] );
			const points = await measure.selectedPoints();
			const end = points["2"] ?? { x: 0, y: 0 };
			const away = Math.hypot( end.x - center.x, end.y - center.y );
			assert.ok(
				Math.abs( away - radius ) <= 0.75,
				`a point 4px outside a drawn disc snaps onto its outline at ${
					Math.round( angle * 180 / Math.PI )
				} degrees (${away})`
			);
			await measure.click( "button", "Clear all" );
		}

		await measure.click( "button", "circle" );
		await page.keyboard.down( "Alt" );
		await drag( [ center.x, center.y ], [ center.x + radius + 3, center.y + 1 ] );
		await page.keyboard.up( "Alt" );
		await settle();
		const circle = await measure.selectedPoints();
		const middle = circle.Center ?? { x: 0, y: 0 };
		const handle = circle.Radius ?? { x: 0, y: 0 };
		const measured = Math.hypot( handle.x - middle.x, handle.y - middle.y );
		assert.ok(
			Math.abs( measured - radius ) <= 0.5,
			`a circle measurement fits a drawn circle (${measured})`
		);
	},
	"curves.html"
);

await runTest(
	"measureScrolledPixels",
	async ( session ) => {
		const { page, settle } = session;
		const measure = await measureTools( session );
		const scrollTo = async ( y: number ) => {
			await page.evaluate( `window.scrollTo( { top: ${y}, behavior: "instant" } )` );
			await page.waitForTimeout( 900 );
		};

		await page.mouse.move( 450, 300 );
		await page.mouse.down();
		await page.mouse.move( 470, 330, { steps: 3 } );
		await page.mouse.wheel( 0, 900 );
		await page.waitForTimeout( 900 );
		const scrolled = await page.evaluate<number>( "window.scrollY" );
		const shapeTop = 1300 - scrolled;
		await page.mouse.move( 560, shapeTop + 3, { steps: 4 } );
		await page.waitForTimeout( 100 );
		await page.mouse.move( 560, shapeTop + 3 );
		await page.mouse.up();
		await settle();
		const drawn = await measure.selectedPoints();
		assert.ok(
			Math.abs( ( drawn["2"]?.y ?? 0 ) - 1300 ) <= 0.5,
			`after a wheel during a drag the corner snaps to a newly visible edge (${
				drawn["2"]?.y
			})`
		);

		await measure.click( "button", "Clear all" );
		await scrollTo( 0 );
		await scrollTo( 600 );
		await page.mouse.move( 400, 50 );
		await page.mouse.down();
		await page.mouse.move( 500, 700, { steps: 4 } );
		await page.mouse.up();
		await settle();
		await page.mouse.move( 450, 600 );
		await page.mouse.down();
		await page.mouse.move( 250, 208, { steps: 8 } );
		await page.waitForTimeout( 100 );
		await page.mouse.up();
		await settle();
		const moved = await measure.selectedPoints();
		assert.ok(
			Math.abs( ( moved["1"]?.y ?? 0 ) - 260 ) <= 0.5,
			`a corner above the view snaps to a shape scrolled out of view (${moved["1"]?.y})`
		);

		await measure.click( "button", "Clear all" );
		await page.evaluate( "document.getElementById( 'scroller' ).scrollTop = 400" );
		await page.waitForTimeout( 700 );
		const bandTop = 700 + 500 - 400 - 600;
		await page.mouse.move( 850, bandTop + 3 );
		await page.mouse.move( 851, bandTop + 3 );
		await settle();
		const guide = await measure.overlayLine( "row", bandTop, 1150, 1 );
		assert.ok(
			guide.some( isPixelsColor ),
			`after an inner scroll the guide is where the edge is now (${JSON.stringify( guide )})`
		);
	},
	"scrolling-pixels.html"
);
