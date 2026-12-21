import assert from "node:assert/strict";
import type { Frame } from "playwright";
import { runTest } from "./harness.ts";

await runTest(
	"library",
	async ( { page, extensionOrigin, fixtureOrigin, settle, drag, openStyleTools } ) => {
		const styleTools = await openStyleTools();
		const frameContaining = async ( gallery: typeof page, needle: string ): Promise<Frame> => {
			for ( let attempt = 0; attempt < 20; attempt++ ) {
				for ( const frame of gallery.frames() ) {
					const content = await frame.content().catch( () => "" );
					if ( frame !== gallery.mainFrame() && content.includes( needle ) ) return frame;
				}
				await gallery.waitForTimeout( 150 );
			}
			throw new Error( `No frame contains ${needle}` );
		};
		const saveCapture = async ( pattern: RegExp ) => {
			await styleTools( `
			await waitFor( () => ${pattern}.test( document.querySelector( ".components" )?.dataset.name ?? "" ) );
			const save = await waitFor( () => {
				const button = byText( "button", "Save to Library" );
				return button && !button.disabled ? button : null;
			}, 15000 );
			save.click();
			await waitFor( () => /Saved/.test( document.body.innerText ) );
		` );
			await settle();
		};

		const cta = await page.locator( ".cta" ).boundingBox();
		if ( !cta ) throw new Error( "No .cta" );
		await page.keyboard.press( "c" );
		await page.mouse.move( cta.x + cta.width / 2, cta.y + cta.height / 2 );
		await settle();
		await page.mouse.click( cta.x + cta.width / 2, cta.y + cta.height / 2 );
		await saveCapture( /Call to action/ );

		await drag( [ 700, 500 ], [ 800, 560 ] );
		await saveCapture( /Region/ );

		const gallery = await page.context().newPage();
		const waitForCardCount = async ( expected: number ) => {
			for ( let attempt = 0; attempt < 40; attempt++ ) {
				if ( await gallery.locator( ".libraryItem" ).count() === expected ) return;
				await gallery.waitForTimeout( 100 );
			}
			assert.equal( await gallery.locator( ".libraryItem" ).count(), expected );
		};
		await gallery.goto( `${extensionOrigin}/gallery/gallery.html` );
		await gallery.waitForSelector( ".libraryItem" );
		await waitForCardCount( 2 );
		assert.deepEqual(
			await gallery.locator( "[aria-label=\"Kind\"] .segment" ).allTextContents(),
			[ "All 2", "Button 1", "Image 1" ]
		);
		assert.equal(
			await gallery
				.locator( ".libraryItem", {
					has: gallery.locator( ".tag", { hasText: "Button" } )
				} )
				.locator( "a.source" )
				.getAttribute( "href" ),
			`${fixtureOrigin}/page.html`
		);
		const buttonPreview = await frameContaining( gallery, "Call to action" );
		assert.equal(
			await buttonPreview.evaluate(
				"getComputedStyle( document.querySelector( 'button, a, [class]' ) ).backgroundColor"
			),
			"rgb(51, 102, 255)",
			"the preview renders the captured CSS"
		);

		await gallery.locator( "[aria-label=\"Kind\"] .segment", { hasText: "Image" } ).click();
		assert.equal( await gallery.locator( ".libraryItem" ).count(), 1 );
		await gallery.locator( "[aria-label=\"Kind\"] .segment", { hasText: "All" } ).click();
		await gallery.locator( ".search" ).fill( "region" );
		assert.equal( await gallery.locator( ".libraryItem" ).count(), 1 );
		await gallery.locator( ".search" ).fill( "" );

		const imageCard = gallery.locator( ".libraryItem", {
			has: gallery.locator( ".tag", { hasText: "Image" } )
		} );
		await imageCard.getByRole( "button", { name: "Delete" } ).click();
		await imageCard.getByRole( "button", { name: "Yes, delete" } ).click();
		await waitForCardCount( 1 );

		await gallery.locator( ".libraryItem .preview, .libraryItem iframe" ).first().click();
		await gallery.waitForSelector( ".liveFrame" );
		await gallery.waitForSelector( ".colorEdit input" );
		const live = await gallery.evaluate<{ reloaded: boolean; changed: boolean } | null>(
			`( async () => {
			const frame = document.querySelector( ".liveFrame" );
			const input = document.querySelector( ".colorEdit input" );
			if ( !frame?.contentWindow || !input ) return null;
			frame.contentWindow.stillLoaded = true;
			input.value = "#ff0000";
			input.dispatchEvent( new Event( "input", { bubbles: true } ) );
			await new Promise( ( resolve ) => setTimeout( resolve, 300 ) );
			const style = frame.contentDocument?.getElementById( "st-live-css" )?.textContent ?? "";
			return {
				reloaded: !frame.contentWindow.stillLoaded,
				changed: /#ff0000|rgb\\(255, 0, 0/i.test( style )
			};
		} )()`
		);
		assert.ok( live, "the entry opens with a live preview and color edits" );
		assert.equal( live.reloaded, false, "a color edit doesn't reload the live preview" );
		assert.equal( live.changed, true, "the edit reaches the preview's stylesheet" );
	}
);
