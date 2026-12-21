import assert from "node:assert/strict";
import { runTest } from "./harness.ts";
import type { ImageDifference } from "./imageDifference.ts";
import { imageDifference } from "./imageDifference.ts";

const isClose = ( { sameSize, differing, largest, pixels }: ImageDifference ) =>
	sameSize && ( differing === 0 || ( differing <= pixels * 0.01 && largest <= 24 ) );

await runTest(
	"inlineVariables",
	async ( { page, settle, inPanel, openStyleTools } ) => {
		const styleTools = await openStyleTools();
		const title = page.locator( "#title" );
		const original = await title.screenshot();
		const box = await title.boundingBox();
		if ( !box ) throw new Error( "No title" );
		await page.keyboard.press( "c" );
		await settle();
		await page.mouse.move( box.x + box.width - 2, box.y + 2, { steps: 3 } );
		await page.waitForTimeout( 500 );
		await page.mouse.click( box.x + box.width - 2, box.y + 2 );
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
		const code = await styleTools<{ html: string; css: string }>( `
			await waitFor( () => document.querySelector( '.components pre[aria-label="CSS code"]' ) );
			return {
				html: document.querySelector( '.components pre[aria-label="HTML code"]' ).textContent,
				css: document.querySelector( '.components pre[aria-label="CSS code"]' ).textContent
			};
		` );

		assert.match( code.css, /color: var\(--tone\);/, "the letter keeps the page's variable" );
		assert.match( code.css, /rotate: var\(--arc-angle, 0deg\);/ );
		assert.match( code.css, /translate: 0 var\(--arc-y, 0\);/ );
		assert.equal(
			code.html.match( /class="title__letter"/g )?.length,
			6,
			"every letter shares one class"
		);
		assert.doesNotMatch( code.html, /title__letter-\d/, "no look-alike letter classes" );
		assert.match( code.html, /style="--tone: var\(--red\)"/, "the word keeps its inline tone" );
		assert.match( code.html, /style="--arc-y: [-\d.]+px; --arc-angle: [-\d.]+deg"/ );
		assert.match( code.css, /--red: #ec3750;/, "a variable the inline value names is defined" );

		const srcdoc = await styleTools<string>(
			`return document.querySelector( '[aria-label="States"] iframe' ).getAttribute( "srcdoc" );`
		);
		const preview = await page.context().newPage();
		await preview.setViewportSize( { width: 1200, height: 800 } );
		await preview.setContent( srcdoc );
		await preview.waitForTimeout( 300 );
		const captured = await preview.locator( ".title" ).first().screenshot();
		await preview.close();
		const scratch = await page.context().newPage();
		const difference = await imageDifference( scratch, original, captured );
		await scratch.close();
		assert.ok( isClose( difference ), `the capture matches: ${JSON.stringify( difference )}` );
	},
	"inline-variables.html"
);
