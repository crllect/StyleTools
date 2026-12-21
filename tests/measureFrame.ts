import assert from "node:assert/strict";
import { runTest } from "./harness.ts";

await runTest(
	"measureFrame",
	async ( { page, settle, drag, inPanel, openStyleTools } ) => {
		const styleTools = await openStyleTools();
		await styleTools.view( "Measure" );
		await page.keyboard.press( "m" );
		await settle();
		const readout = async () => {
			await page.waitForTimeout( 400 );
			return styleTools.text();
		};
		const overlayRows = ( x: number ) =>
			inPanel<number[]>( `
				const canvas = panel.querySelector( "canvas.overlay" );
				const scale = canvas.width / canvas.clientWidth;
				const context = canvas.getContext( "2d" );
				const rows = [];
				for ( let y = 0; y < 320; y++ ) {
					if ( context.getImageData( ${x} * scale, y * scale, 1, 1 ).data[3] > 0 ) rows.push( y );
				}
				return rows;
			` );
		const near = ( rows: number[], target: number ) =>
			rows.some( ( row ) => Math.abs( row - target ) <= 2 );

		await page.mouse.move( 150, 140, { steps: 4 } );
		await page.waitForTimeout( 400 );
		await page.mouse.move( 151, 141 );
		await page.waitForTimeout( 300 );
		await page.mouse.click( 151, 141 );
		assert.match(
			await readout(),
			/Width 120px .*Height 80px/,
			"a click fits the element inside the frame, not the frame"
		);

		await inPanel( `return true;` );
		await styleTools( `byText( "button", "Clear all" ).click();` );
		await page.mouse.move( 94, 104, { steps: 3 } );
		await page.waitForTimeout( 400 );
		await drag( [ 93, 103 ], [ 208, 177 ] );
		assert.match(
			await readout(),
			/Width 120px .*Height 80px/,
			"dragging snaps to the edges of elements inside the frame"
		);

		const ranges = ( rows: number[] ) =>
			rows
				.reduce<number[][]>( ( spans, row ) => {
					const last = spans.at( -1 );
					if ( last && row === ( last[1] ?? 0 ) + 1 ) last[1] = row;
					else spans.push( [ row, row ] );
					return spans;
				}, [] )
				.map( ( [ from, to ] ) => `${from}-${to}` )
				.join( " " );
		const before = await overlayRows( 150 );
		assert.ok(
			near( before, 100 ) && near( before, 180 ),
			`drawn where the box is (${before.join( "," )})`
		);
		await page.frame( { url: /srcdoc/ } )?.evaluate( "window.scrollTo( 0, 50 )" );
		await page.waitForTimeout( 500 );
		const after = await overlayRows( 150 );
		assert.ok(
			near( after, 50 ) && near( after, 130 ) && !near( after, 180 ),
			`the measurement follows the frame's scroll (${ranges( after )})`
		);

		await styleTools( `byText( "button", "Clear all" ).click();` );
		await drag( [ 500, 400 ], [ 650, 450 ] );
		const boxRight = 40 + 50 + 120;
		await page.mouse.move( 640, 425 );
		await page.mouse.down();
		await page.mouse.move( 640 - 288, 425 - 330, { steps: 6 } );
		await page.waitForTimeout( 400 );
		await page.mouse.move( 640 - 287, 425 - 330 );
		await page.waitForTimeout( 400 );
		await page.mouse.move( 640 - 288, 425 - 330 );
		await page.waitForTimeout( 300 );
		await page.mouse.up();
		await settle();
		const moved = await styleTools<{ x: number } | null>( `
			const state = await chrome.runtime.sendMessage( { type: "toolState", tabId: chrome.devtools.inspectedWindow.tabId, tool: "Ruler" } );
			const selected = state?.measurements.find( ( entry ) => entry.isSelected );
			return selected?.points.find( ( point ) => point.label === "1" ) ?? null;
		` );
		assert.ok(
			Math.abs( ( moved?.x ?? 0 ) - boxRight ) <= 0.01,
			`a shape's edge snaps to an element in the frame while the cursor is far away (${moved?.x})`
		);
	},
	"measure-frame.html"
);
