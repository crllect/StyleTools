import assert from "node:assert/strict";
import { eventually, runTest } from "./harness.ts";

const red = { left: 140, top: 120, right: 340, bottom: 240 };
const blue = { left: 340.4, top: 280.6, right: 490.6, bottom: 381.1 };

await runTest(
	"pixels",
	async (
		{ page, settle, inPanel, drag, openStyleTools }
	) => {
		const inStyleTools = await openStyleTools();
		const readoutSize = async () => {
			await page.waitForTimeout( 350 );
			const text = await inStyleTools<string>(
				`return document.querySelector( "[data-measurement][aria-current='true']" )?.innerText.replace( /\\s+/g, " " ) ?? "";`
			);
			const width = /Width ([\d.]+)px/.exec( text )?.[1];
			const height = /Height ([\d.]+)px/.exec( text )?.[1];
			return { width: Number( width ), height: Number( height ) };
		};
		const toast = () =>
			inPanel<string>( `return panel.querySelector( ".toast" ).textContent;` );
		const waitForToast = ( pattern: RegExp ) =>
			inPanel<string>( `
			for ( let attempt = 0; attempt < 100; attempt++ ) {
				const text = panel.querySelector( ".toast" ).textContent;
				if ( ${pattern}.test( text ) ) return text;
				await new Promise( ( resolve ) => setTimeout( resolve, 50 ) );
			}
			return panel.querySelector( ".toast" ).textContent;
		` );

		const waitForPixels = () =>
			inPanel( `await waitFor( () => window.styleTools.hasPixels(), 5000 );` );

		await inStyleTools.view( "Measure" );
		await page.keyboard.press( "m" );
		await settle();
		await waitForPixels();

		await drag( [ red.left + 3, red.top + 3 ], [ red.right - 3, red.bottom - 2 ] );
		assert.deepEqual(
			await readoutSize(),
			{ width: 200, height: 120 },
			"Measure snaps to a crisp shape drawn on the canvas"
		);

		await drag( [ blue.left + 3, blue.top + 4 ], [ blue.right - 4, blue.bottom - 3 ] );
		const antiAliased = await readoutSize();
		assert.ok(
			Math.abs( antiAliased.width - ( blue.right - blue.left ) ) <= 1,
			`an anti-aliased shape's width is within 1px (${antiAliased.width})`
		);
		assert.ok(
			Math.abs( antiAliased.height - ( blue.bottom - blue.top ) ) <= 1,
			`and its height too (${antiAliased.height})`
		);

		await inStyleTools(
			`byText( "label", "Snap" ).click(); byText( "button", "Clear all" ).click();`
		);
		await drag( [ red.left + 3, red.top + 3 ], [ red.right - 3, red.bottom - 2 ] );
		assert.deepEqual(
			await readoutSize(),
			{ width: 194, height: 115 },
			"without snapping the drag is measured as drawn"
		);

		const overlayPixel = ( x: number, y: number ) =>
			inPanel<number[]>( `
				const canvas = panel.querySelector( "canvas.overlay" );
				const scale = canvas.width / canvas.clientWidth;
				return [ ...canvas.getContext( "2d" ).getImageData( ${x} * scale, ${y} * scale, 1, 1 ).data ];
			` );
		const isDistanceRed = ( [ r = 0, g = 0, b = 0 ]: number[] ) => r > 200 && g < 110 && b < 80;
		const isPixelPurple = ( [ r = 0, g = 0, b = 0 ]: number[] ) =>
			r > 120 && g < 120 && b > 200;
		const centerY = ( red.top + red.bottom ) / 2;
		await page.keyboard.press( "v" );
		await settle();
		await page.mouse.click( 300, 400 );
		await settle();
		await page.keyboard.down( "Alt" );
		await page.mouse.move( red.left + 3, centerY, { steps: 3 } );
		await settle();
		const aboveEdge = await overlayPixel( red.left, 60 );
		assert.ok(
			!isDistanceRed( aboveEdge ),
			`the along-edge span is patch-limited, so it is not drawn as a distance (${aboveEdge})`
		);
		const endOfLine = await overlayPixel( red.left - 1, centerY );
		assert.ok(
			isDistanceRed( endOfLine ),
			`the line to the canvas's left side starts at x 140 (${endOfLine})`
		);
		const edgeLine = await Promise.all(
			[ 2, 3, 4, 5, 6, 7, 8 ].map( ( offset ) => overlayPixel( red.left, centerY + offset ) )
		);
		assert.ok(
			edgeLine.some( isPixelPurple ),
			`the pixel edge is marked in the pixel snap color (${JSON.stringify( edgeLine )})`
		);
		await page.mouse.move( 240, centerY, { steps: 3 } );
		await settle();
		assert.ok(
			!isDistanceRed( await overlayPixel( red.left, 60 ) ),
			"away from any edge the hovered canvas is the selection itself, so nothing is measured"
		);
		await page.keyboard.up( "Alt" );
		await settle();

		await page.keyboard.press( "i" );
		await settle();
		assert.equal(
			await eventually(
				() =>
					inStyleTools<string | null>(
						`return document.querySelector( "[aria-label='Tools'] button[aria-label='Pick color']" )?.getAttribute( "aria-pressed" ) ?? null;`
					),
				( value ) => value === "true"
			),
			"true",
			"I starts the loupe"
		);
		await page.mouse.move( 200, 180, { steps: 3 } );
		const loupeDrawn = await inPanel<boolean>( `
		const isDrawn = () => {
			const canvas = panel.querySelector( "canvas.loupe" );
			const scale = canvas.width / canvas.clientWidth;
			const box = canvas.getBoundingClientRect();
			if ( canvas.hidden || box.left !== 200 + 24 || box.top !== 180 + 24 ) return false;
			const [ r, g, b ] = canvas.getContext( "2d" ).getImageData( ( 70 + 5 ) * scale, ( 70 + 5 ) * scale, 1, 1 ).data;
			return r === 225 && g === 29 && b === 72;
		};
		return waitFor( isDrawn, 5000 ).catch( () => false );
	` );
		assert.equal( loupeDrawn, true, "the loupe shows the canvas pixels magnified" );
		await page.mouse.click( 200, 180 );
		assert.match(
			await waitForToast( /Copied/ ),
			/Copied #e11d48/,
			"a click picks the canvas color"
		);
		const loupeLeft = () =>
			inPanel<number>(
				`return panel.querySelector( "canvas.loupe" ).getBoundingClientRect().left;`
			);
		await page.keyboard.down( "Shift" );
		await page.mouse.move( 250, 180, { steps: 5 } );
		await page.waitForTimeout( 200 );
		assert.equal(
			await loupeLeft(),
			200 + 10 + 24,
			"holding Shift moves the picker at a fifth"
		);
		assert.equal(
			await inPanel<boolean>( `return panel.querySelector( ".loupeMarker" ).hidden;` ),
			false,
			"and marks the exact point"
		);
		await page.keyboard.up( "Shift" );
		await page.mouse.move( 260, 180 );
		await page.waitForTimeout( 200 );
		assert.equal( await loupeLeft(), 260 + 24, "letting go follows the cursor again" );
		await page.mouse.move( 200, 180 );

		await page.keyboard.press( "c" );
		await settle();
		await drag( [ red.left, red.top ], [ red.right, red.bottom ] );
		assert.match( await waitForToast( /Captured|couldn't/ ), /Captured "Region"/ );

		await inStyleTools.view( "Components" );
		const preview = await inStyleTools<{ width: number; height: number; corner: number[] }>( `
		const frame = await waitFor( () => document.querySelector( "iframe.componentPreview" ) );
		const source = /src="(data:image\\/png[^"]+)"/.exec( frame.srcdoc )[1];
		const image = new Image();
		image.src = source;
		await image.decode();
		const canvas = new OffscreenCanvas( image.naturalWidth, image.naturalHeight );
		const context = canvas.getContext( "2d" );
		context.drawImage( image, 0, 0 );
		return {
			width: image.naturalWidth,
			height: image.naturalHeight,
			corner: [ ...context.getImageData( 2, 2, 1, 1 ).data.slice( 0, 3 ) ]
		};
	` );
		assert.deepEqual(
			preview,
			{ width: 200, height: 120, corner: [ 225, 29, 72 ] },
			"the region is saved as an image of exactly what was drawn, without our overlay"
		);
		assert.ok( ( await toast() ).length > 0 );
	},
	"canvas.html"
);
