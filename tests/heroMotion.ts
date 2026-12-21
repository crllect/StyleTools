import assert from "node:assert/strict";
import { runTest } from "./harness.ts";

await runTest(
	"heroMotion",
	async ( { page, settle, inPanel, openStyleTools, worker } ) => {
		await worker.evaluate( `chrome.storage.local.get( "preferences" ).then( ( stored ) =>
			chrome.storage.local.set( { preferences: { ...stored.preferences, copiesJavaScript: true } } )
		)` );
		const styleTools = await openStyleTools();
		const hero = await page.locator( ".hero" ).boundingBox();
		if ( !hero ) throw new Error( "No hero" );
		await page.keyboard.press( "c" );
		await settle();
		await page.mouse.move( hero.x + 3, hero.y + 3, { steps: 3 } );
		await page.waitForTimeout( 500 );
		await page.mouse.click( hero.x + 3, hero.y + 3 );
		const toast = await inPanel<string>( `
			for ( let attempt = 0; attempt < 600; attempt++ ) {
				const text = panel.querySelector( ".toast" ).textContent;
				if ( /Captured|couldn't/.test( text ) ) return text;
				await new Promise( ( resolve ) => setTimeout( resolve, 50 ) );
			}
			return panel.querySelector( ".toast" ).textContent;
		` );
		assert.match(
			toast,
			/with a (2\.9|3|3\.1)s loop/,
			"the loop is found even though the hero is rebuilt every cycle"
		);
		await inPanel( `
			await waitFor( () => /Recording interaction|Recorded \\d+ states/.test( panel.querySelector( ".toast" ).textContent ), 15000 );
		` );
		await page.keyboard.press( "c" );
		await inPanel( `
			await waitFor( () => /No interaction recorded|Recorded \\d+ states/.test( panel.querySelector( ".toast" ).textContent ), 15000 );
		` );

		await styleTools.view( "Components" );
		const panel = await styleTools<{ css: string; sources: string }>( `
			await waitFor( () => document.querySelector( '[aria-label="Motion source"]' ) );
			return {
				css: document.querySelector( '.components pre[aria-label="CSS code"]' ).textContent,
				sources: document.querySelector( '[aria-label="Motion source"]' ).textContent
			};
		` );
		assert.match(
			panel.css,
			/@keyframes hero-stroke-dasharray-\d+/,
			"drawn icons get keyframes"
		);
		assert.match( panel.css, /@keyframes hero-transform-\d+/, "the logo's movement is kept" );
		assert.match(
			panel.css,
			/transform-box: fill-box;/,
			"the logo scales around its own box, not the svg's corner"
		);
		assert.match( panel.css, /animation: [^;]*infinite/, "a loop plays forever" );
		assert.match( panel.sources, /hero-motion\.js/, "the source points at the script" );
		assert.match( panel.sources, /setAttribute stroke-dasharray/ );
		assert.match(
			panel.sources,
			/icon\.setAttribute\( "stroke-dasharray"/,
			"the snippet shows the line that animates it"
		);
		assert.equal(
			await page.evaluate<boolean>(
				"Element.prototype.setAttribute.toString().includes( \"[native code]\" )"
			),
			true,
			"the page's own functions are restored after recording"
		);
	},
	"hero-motion.html",
	120_000
);
