import assert from "node:assert/strict";
import { runTest } from "./harness.ts";
import type { ImageDifference } from "./imageDifference.ts";
import { imageDifference } from "./imageDifference.ts";

const isClose = ( { sameSize, differing, largest, pixels }: ImageDifference ) =>
	sameSize && ( differing === 0 || ( differing <= pixels * 0.01 && largest <= 24 ) );

await runTest(
	"customizerCapture",
	async ( { page, settle, inPanel, openStyleTools } ) => {
		const styleTools = await openStyleTools();
		const card = page.locator( "#card" );
		const original = await card.screenshot();
		const box = await card.boundingBox();
		if ( !box ) throw new Error( "No card" );
		await page.keyboard.press( "c" );
		await settle();
		await page.mouse.move( box.x + 4, box.y + 4, { steps: 3 } );
		await page.waitForTimeout( 500 );
		await page.mouse.click( box.x + 4, box.y + 4 );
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

		const resetBlock =
			/\n\t\.card__reset-button \{\n([\s\S]*?)(?:\n\n|\n\t\})/.exec( code.css )?.[1] ?? "";
		assert.ok( resetBlock.length > 0, "the reset button has its own block" );
		assert.doesNotMatch( resetBlock, /^\s*opacity:/m, "the base rule is the enabled look" );
		assert.match(
			code.css,
			/&:disabled \{[^}]*opacity: 0\.5;/,
			"the faded look is a :disabled rule on the button"
		);
		assert.match( code.html, /<button class="card__reset-button"[^>]* disabled/ );
		assert.match(
			code.css,
			/\n\t\.card__reset-button \{[^}]*color: /,
			"a button keeps its color, which buttons don't inherit"
		);
		assert.match( code.html, /style="--bar-width: 3\.3%"/, "the odd slider sets a variable" );
		assert.match( code.css, /width: var\(--bar-width\);/ );
		assert.match( code.css, /width: calc\(100% - var\(--bar-width\)\);/ );
		assert.doesNotMatch( code.css, /card__bar--2/, "no modifier class is left" );

		const tileDocument = () =>
			styleTools<string>(
				`return document.querySelector( '[aria-label="States"] iframe' ).getAttribute( "srcdoc" );`
			);
		const scratch = await page.context().newPage();
		await scratch.setViewportSize( { width: 1200, height: 800 } );
		const renderedCard = async ( srcdoc: string ) => {
			const preview = await page.context().newPage();
			await preview.setViewportSize( { width: 1200, height: 800 } );
			await preview.setContent( srcdoc );
			await preview.waitForTimeout( 300 );
			const shot = await preview.locator( ".card" ).first().screenshot();
			await preview.close();
			return shot;
		};
		const optimized = await imageDifference(
			scratch,
			original,
			await renderedCard( await tileDocument() )
		);
		assert.ok(
			isClose( optimized ),
			`the optimized card matches: ${JSON.stringify( optimized )}`
		);

		await styleTools( `
			[ ...document.querySelectorAll( "label.check" ) ]
				.find( ( label ) => label.textContent.includes( "Optimize" ) )
				.querySelector( "input" )
				.click();
			return true;
		` );
		await page.waitForTimeout( 300 );
		const raw = await imageDifference(
			scratch,
			original,
			await renderedCard( await tileDocument() )
		);
		assert.ok( isClose( raw ), `the raw card matches: ${JSON.stringify( raw )}` );
		await scratch.close();
	},
	"customizer.html"
);
