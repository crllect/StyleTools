import assert from "node:assert/strict";
import { runTest } from "./harness.ts";
import type { ImageDifference } from "./imageDifference.ts";
import { imageDifference } from "./imageDifference.ts";

const isClose = ( { sameSize, differing, largest, pixels }: ImageDifference ) =>
	sameSize && ( differing === 0 || ( differing <= pixels * 0.01 && largest <= 24 ) );

await runTest(
	"captureBorders",
	async ( { page, settle, inPanel, openStyleTools } ) => {
		const styleTools = await openStyleTools();
		const list = page.locator( "#list" );
		const original = await list.screenshot();
		const box = await list.boundingBox();
		if ( !box ) throw new Error( "No list" );
		await page.keyboard.press( "c" );
		await settle();
		await page.mouse.move( box.x + 20, box.y + 10, { steps: 3 } );
		await page.waitForTimeout( 500 );
		await page.keyboard.press( "ArrowUp" );
		await page.waitForTimeout( 200 );
		await page.mouse.click( box.x + 20, box.y + 10 );
		const toast = await inPanel<string>( `
			for ( let attempt = 0; attempt < 100; attempt++ ) {
				const text = panel.querySelector( ".toast" ).textContent;
				if ( /Captured/.test( text ) ) return text;
				await new Promise( ( resolve ) => setTimeout( resolve, 50 ) );
			}
			return panel.querySelector( ".toast" ).textContent;
		` );
		assert.match( toast, /Captured/ );
		await styleTools.view( "Components" );
		const css = await styleTools<string>( `
			await waitFor( () => document.querySelector( '.components pre[aria-label="CSS code"]' ) );
			return document.querySelector( '.components pre[aria-label="CSS code"]' ).textContent;
		` );
		assert.match(
			css,
			/border-top: 1px solid #ccc;/,
			"a one-side border that matches the parent's width keeps its width"
		);
		const srcdoc = await styleTools<string>(
			`return document.querySelector( '[aria-label="States"] iframe' ).getAttribute( "srcdoc" );`
		);
		const preview = await page.context().newPage();
		await preview.setViewportSize( { width: 1200, height: 800 } );
		await preview.setContent( srcdoc );
		await preview.waitForTimeout( 300 );
		const captured = await preview.locator( "body > :first-child" ).screenshot();
		await preview.close();
		const scratch = await page.context().newPage();
		const difference = await imageDifference( scratch, original, captured );
		await scratch.close();
		assert.ok( isClose( difference ), `the capture matches: ${JSON.stringify( difference )}` );
	},
	"capture-borders.html"
);
