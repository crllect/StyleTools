import assert from "node:assert/strict";
import type { TestSession } from "./harness.ts";
import { runTest } from "./harness.ts";

type Point = { x: number; y: number };

type MeasureEntry = {
	isSelected: boolean;
	points: { label: string; x: number; y: number }[];
};

type Pixel = number[];

const isBorderColor = ( [ red = 0, green = 0, blue = 0 ]: Pixel ) =>
	red > 200 && green < 120 && blue > 60 && blue < 180;

const isCenterColor = ( [ red = 0, green = 0, blue = 0 ]: Pixel ) =>
	red > 200 && green > 170 && blue < 120;

const measureTools = async ( session: TestSession ) => {
	const { page, settle, inPanel, openStyleTools } = session;
	const styleTools = await openStyleTools();
	await styleTools.view( "Measure" );
	await page.keyboard.press( "m" );
	await settle();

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

	const dragSlowly = async ( from: [ number, number ], to: [ number, number ], steps = 8 ) => {
		await page.mouse.move( ...from );
		await page.mouse.down();
		await page.mouse.move( ...to, { steps } );
		await page.waitForTimeout( 100 );
		await page.mouse.up();
		await settle();
	};

	const overlayPixel = ( x: number, y: number ) =>
		inPanel<Pixel>( `
			const canvas = panel.querySelector( "canvas.overlay" );
			const scale = canvas.width / canvas.clientWidth;
			return [ ...canvas.getContext( "2d" ).getImageData( Math.floor( ${x} * scale ), Math.floor( ${y} * scale ), 1, 1 ).data ];
		` );

	const columnsNear = async ( x: number, y: number, reach: number ) => {
		const pixels: Pixel[] = [];
		for ( let column = Math.floor( x ) - reach; column <= Math.ceil( x ) + reach; column++ ) {
			pixels.push( await overlayPixel( column, y ) );
		}
		return pixels;
	};

	const rowsNear = async ( x: number, y: number, reach: number ) => {
		const pixels: Pixel[] = [];
		for ( let row = Math.floor( y ) - reach; row <= Math.ceil( y ) + reach; row++ ) {
			pixels.push( await overlayPixel( x, row ) );
		}
		return pixels;
	};

	return { styleTools, selectedPoints, click, dragSlowly, overlayPixel, columnsNear, rowsNear };
};

const near = ( actual: number, expected: number, tolerance = 0.01 ) =>
	Math.abs( actual - expected ) <= tolerance;

await runTest(
	"measureCenter",
	async ( session ) => {
		const { page, settle, inPanel, drag } = session;
		const measure = await measureTools( session );
		await measure.click( "label", "Viewport center" );
		const center = await inPanel<Point>( `
			const canvas = panel.querySelector( "canvas.overlay" );
			return { x: canvas.clientWidth / 2, y: canvas.clientHeight / 2 };
		` );
		assert.ok(
			center.x < 600,
			`the center leaves out the classic scrollbar (${center.x})`
		);

		await drag( [ 100, 100 ], [ 300, 200 ] );
		const moveBy = Math.round( center.x - 4 ) - 200;
		await measure.dragSlowly( [ 200, 150 ], [ 200 + moveBy, 150 ] );
		const moved = await measure.selectedPoints();
		assert.ok(
			near( moved.Center?.x ?? 0, center.x ),
			`moving a shape snaps its center to the viewport center (${moved.Center?.x} against ${center.x})`
		);

		const pressX = Math.round( center.x );
		const leftGap = Math.round( center.x - 3 ) - ( moved["1"]?.x ?? 0 );
		await measure.dragSlowly( [ pressX, 150 ], [ pressX + Math.round( leftGap ), 150 ] );
		const byLeft = await measure.selectedPoints();
		assert.ok(
			near( byLeft["1"]?.x ?? 0, center.x ),
			`and its left edge (${byLeft["1"]?.x} against ${center.x})`
		);

		await measure.click( "button", "Clear all" );
		await measure.dragSlowly( [ 100, 300 ], [ Math.round( center.x ) - 3, 380 ] );
		const drawn = await measure.selectedPoints();
		assert.ok(
			near( drawn["2"]?.x ?? 0, center.x ),
			`drawing snaps the end corner to the center (${drawn["2"]?.x})`
		);

		await measure.click( "button", "Clear all" );
		await drag( [ 100, 450 ], [ 400, 550 ] );
		await page.mouse.move( 400, 550 );
		await settle();
		await measure.dragSlowly( [ 400, 550 ], [ Math.round( center.x ) + 3, 560 ] );
		const resized = await measure.selectedPoints();
		assert.ok(
			near( resized["2"]?.x ?? 0, center.x ),
			`dragging a handle snaps it to the center (${resized["2"]?.x})`
		);

		await measure.click( "button", "Clear all" );
		await page.mouse.move( Math.round( center.x ) - 3, 700 );
		await page.mouse.move( Math.round( center.x ) - 2, 700 );
		await settle();
		const guide = await measure.columnsNear( center.x, 100, 1 );
		assert.ok(
			guide.some( isCenterColor ),
			`hovering draws the center guide where the center is (${JSON.stringify( guide )})`
		);
	},
	"measure-center.html",
	undefined,
	{ showsScrollbars: true }
);

await runTest(
	"measureShapeProbes",
	async ( session ) => {
		const { page, settle, drag } = session;
		const measure = await measureTools( session );
		const boxBottom = 470;
		const boxLeft = 120;
		const boxTop = 320;

		await drag( [ 120, 650 ], [ 420, 690 ] );
		await measure.dragSlowly( [ 270, 670 ], [ 270 - 35, 670 - 178 ] );
		const byMiddle = await measure.selectedPoints();
		assert.ok(
			near( byMiddle["1"]?.y ?? 0, boxBottom ),
			`the middle of a long top edge snaps to the box below it (${byMiddle["1"]?.y})`
		);

		await measure.click( "button", "Clear all" );
		await measure.click( "button", "line" );
		await drag( [ 560, 660 ], [ 960, 760 ] );
		await measure.click( "button", "rectangle" );
		await drag( [ 100, 600 ], [ 200, 640 ] );
		await measure.dragSlowly( [ 150, 620 ], [ 650, 677 ] );
		const onLine = await measure.selectedPoints();
		const corner = onLine["2"] ?? { x: 0, y: 0 };
		const lineY = 660 + ( corner.x - 560 ) / 4;
		assert.ok(
			Math.abs( corner.y - lineY ) <= 0.01,
			`a moved rectangle's corner lands on a line (${corner.x}, ${corner.y} against ${lineY})`
		);

		await measure.click( "button", "Clear all" );
		await measure.click( "button", "circle" );
		await page.keyboard.down( "Alt" );
		await drag( [ 240, 438 ], [ 280, 438 ] );
		await page.keyboard.up( "Alt" );
		await page.mouse.move( 280, 438 );
		await settle();
		await measure.dragSlowly( [ 280, 438 ], [ 324, 354 ] );
		const circle = await measure.selectedPoints();
		const middle = circle.Center ?? { x: 0, y: 0 };
		const handle = circle.Radius ?? { x: 0, y: 0 };
		const radius = Math.hypot( handle.x - middle.x, handle.y - middle.y );
		const left = middle.x - radius;
		const top = middle.y - radius;
		const holdsLeft = near( left, boxLeft, 0.1 );
		const holdsTop = near( top, boxTop, 0.1 );
		assert.ok(
			holdsLeft || holdsTop,
			`a circle handle lands one extreme on an edge (left ${left}, top ${top})`
		);
		const columnGuide = await measure.columnsNear( boxLeft, 700, 2 );
		const rowGuide = await measure.rowsNear( 1100, boxTop, 1 );
		assert.equal(
			columnGuide.some( isBorderColor ),
			holdsLeft,
			`the left guide is drawn only when the left extreme is on it (${left})`
		);
		assert.equal(
			rowGuide.some( isBorderColor ),
			holdsTop,
			`the top guide is drawn only when the top extreme is on it (${top})`
		);
	},
	"page.html"
);

await runTest(
	"measureExtendedEdges",
	async ( session ) => {
		const { page, settle } = session;
		const measure = await measureTools( session );
		await measure.click( "label", "Extended edges" );
		await page.waitForTimeout( 300 );
		const dotLefts = Array.from( { length: 32 }, ( _dot, index ) => 100 + index * 33 );
		for ( const left of dotLefts ) {
			await page.mouse.move( left + 3, 100 );
			await page.mouse.move( left + 2, 100 );
			await settle();
			const guide = await measure.columnsNear( left, 300, 1 );
			assert.ok(
				guide.some( isBorderColor ),
				`an 8px element at x ${left} (offset ${left % 32}) is found far from the pointer`
			);
		}
		for ( const [ name, left ] of [ [ "hidden", 811 ], [ "covered", 975 ] ] as const ) {
			await page.mouse.move( left + 3, 100 );
			await page.mouse.move( left + 2, 100 );
			await settle();
			const guide = await measure.columnsNear( left, 300, 6 );
			assert.ok(
				!guide.some( isBorderColor ),
				`a ${name} element is not a snap target`
			);
		}
	},
	"extended-edges.html"
);

await runTest(
	"measureExtendedEdgesHuge",
	async ( session ) => {
		const { page, settle } = session;
		const measure = await measureTools( session );
		await measure.click( "label", "Extended edges" );
		await page.mouse.move( 300, 300 );
		await page.waitForTimeout( 1500 );
		await settle();
		await page.evaluate( "window.longTasks.length = 0" );
		for ( let step = 0; step < 40; step++ ) {
			await page.mouse.move( 100 + step * 20, 200 + ( step % 5 ) * 30 );
			await page.waitForTimeout( 16 );
		}
		await page.waitForTimeout( 300 );
		const longest = await page.evaluate<number>( "Math.max( 0, ...window.longTasks )" );
		console.log( `extended edges hover: longest task ${Math.round( longest )} ms` );
		assert.ok( longest < 50, `hovering with Extended edges stays smooth (${longest} ms)` );
	},
	"huge.html"
);
