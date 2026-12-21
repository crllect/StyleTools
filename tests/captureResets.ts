import assert from "node:assert/strict";
import { runTest } from "./harness.ts";
import type { ImageDifference } from "./imageDifference.ts";
import { imageDifference } from "./imageDifference.ts";

const isClose = ( { sameSize, differing, largest, pixels }: ImageDifference ) =>
	sameSize && ( differing === 0 || ( differing <= pixels * 0.01 && largest <= 24 ) );

await runTest(
	"captureResets",
	async ( { page, settle, inPanel, openStyleTools } ) => {
		const styleTools = await openStyleTools();
		const card = page.locator( "#card" );
		const original = await card.screenshot();
		const box = await card.boundingBox();
		if ( !box ) throw new Error( "No card" );
		await page.keyboard.press( "c" );
		await settle();
		await page.mouse.move( box.x + 6, box.y + 6, { steps: 3 } );
		await page.waitForTimeout( 500 );
		await page.mouse.click( box.x + 6, box.y + 6 );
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
		const srcdoc = await styleTools<string>( `
			return ( await waitFor( () => document.querySelector( '[aria-label="States"] iframe' ) ) ).getAttribute( "srcdoc" );
		` );
		const preview = await page.context().newPage();
		await preview.setViewportSize( { width: 1200, height: 800 } );
		await preview.setContent( srcdoc );
		await preview.waitForTimeout( 300 );
		const looks = await preview.evaluate<{ bullets: string[]; underlines: string[] }>( `( {
			bullets: [ ...document.querySelectorAll( "li" ) ].map( ( item ) => getComputedStyle( item ).listStyleType ),
			underlines: [ ...document.querySelectorAll( "a" ) ].map( ( link ) => getComputedStyle( link ).textDecorationLine )
		} )` );
		assert.ok(
			looks.bullets.every( ( type ) => type === "none" ),
			`a grid list keeps list-style none for its items: ${looks.bullets}`
		);
		assert.ok(
			looks.underlines.every( ( line ) => line === "none" ),
			`links keep text-decoration none: ${looks.underlines}`
		);
		const captured = await preview.locator( "body > :first-child" ).screenshot();
		await preview.close();
		const scratch = await page.context().newPage();
		const difference = await imageDifference( scratch, original, captured );
		await scratch.close();
		assert.ok( isClose( difference ), `the capture matches: ${JSON.stringify( difference )}` );
	},
	"capture-resets.html"
);
