import assert from "node:assert/strict";
import { runTest } from "./harness.ts";
import { imageDifference } from "./imageDifference.ts";

await runTest(
	"captureFidelity",
	async ( { page, settle, inPanel, openStyleTools } ) => {
		const styleTools = await openStyleTools();
		const waitForToast = ( pattern: RegExp ) =>
			inPanel<string>( `
				for ( let attempt = 0; attempt < 100; attempt++ ) {
					const text = panel.querySelector( ".toast" ).textContent;
					if ( ${pattern}.test( text ) ) return text;
					await new Promise( ( resolve ) => setTimeout( resolve, 50 ) );
				}
				return panel.querySelector( ".toast" ).textContent;
			` );
		const captureFinished = () =>
			styleTools( `
				await waitFor( () => {
					const save = [ ...document.querySelectorAll( "button" ) ].find( ( button ) =>
						button.textContent.includes( "Save to Library" )
					);
					return !save || !save.disabled;
				}, 15000 );
				return true;
			` );
		const captureAt = async ( x: number, y: number ) => {
			await captureFinished();
			const isCapturing = await styleTools<boolean>(
				`return document.querySelector( "[aria-label='Tools'] button[aria-label='Capture']" )?.getAttribute( "aria-pressed" ) === "true";`
			);
			if ( !isCapturing ) await page.keyboard.press( "c" );
			await settle();
			await page.mouse.move( x, y, { steps: 3 } );
			await page.waitForTimeout( 500 );
			await page.mouse.click( x, y );
		};
		const css = ( name: string ) =>
			styleTools<string>( `
				await waitFor( () => document.querySelector( ".components" )?.dataset.name === ${
				JSON.stringify( name )
			} );
				return document.querySelector( '.components pre[aria-label="CSS code"]' ).textContent;
			` );

		const chip = await page.locator( "#chip" ).boundingBox();
		if ( !chip ) throw new Error( "No chip" );
		await captureAt( chip.x + chip.width - 8, chip.y + chip.height / 2 );
		assert.match( await waitForToast( /Captured/ ), /Captured "Chip"/ );
		await styleTools.view( "Components" );
		const chipCss = await css( "Chip" );
		assert.match(
			chipCss,
			/background-color: var\(--brand\);/,
			"a variable the rule uses stays"
		);
		assert.match( chipCss, /gap: calc\(var\(--spacing\) \* 2\);/ );
		assert.doesNotMatch(
			chipCss,
			/--unrelated|--scrollbar/,
			"a variable that only shares a value is not used"
		);
		assert.doesNotMatch(
			chipCss,
			/\n\.chip \{[^}]*\b(width|height):/,
			"a component that sizes itself to its content gets no fixed width or height"
		);
		assert.match( chipCss, /__icon \{[^}]*width: 16px;/, "an authored size is kept" );
		assert.doesNotMatch(
			chipCss,
			/__icon \{[^}]*border(-style)?: [^;]*solid/,
			"a zero-width border reset doesn't become a visible border"
		);

		const frame = await page.locator( "#frame" ).boundingBox();
		if ( !frame ) throw new Error( "No frame" );
		await captureAt( frame.x + 60, frame.y + 50 );
		assert.match(
			await waitForToast( /Captured|couldn't/ ),
			/Captured "Inner"/,
			"an element inside a frame is captured, not the frame"
		);
		assert.match( await css( "Inner" ), /background-color: #e11d48;/ );

		const sprite = await page.locator( "#sprite" ).boundingBox();
		if ( !sprite ) throw new Error( "No sprite button" );
		await captureAt( sprite.x + sprite.width - 8, sprite.y + sprite.height / 2 );
		assert.match( await waitForToast( /Captured|couldn't/ ), /Captured "Star"/ );
		const spriteDocument = await styleTools<string>( `
			await waitFor( () => document.querySelector( ".components" )?.dataset.name === "Star" );
			return document.querySelector( '[aria-label="States"] iframe' ).getAttribute( "srcdoc" );
		` );
		assert.match(
			spriteDocument,
			/<symbol id="sprite-star"/,
			"the symbol a <use> points at comes along"
		);
		assert.match( spriteDocument, /<symbol id="sprite-dot"/, "and the symbols it uses" );
		assert.match(
			spriteDocument,
			/<linearGradient id="sprite-fill"/,
			"and the gradients it paints with"
		);
		assert.match(
			spriteDocument,
			/--star-ink: #111111;/,
			"a variable used in an SVG attribute is defined"
		);
		const preview = await page.context().newPage();
		await preview.setContent( spriteDocument );
		assert.ok(
			await preview.evaluate<number>( `document.querySelector( "use" ).getBBox().width` ) > 0,
			"the icon draws in the preview"
		);
		await preview.close();

		const ghost = page.locator( "#ghost" );
		const ghostBox = await ghost.boundingBox();
		if ( !ghostBox ) throw new Error( "No ghost button" );
		await page.mouse.move( 5, 5 );
		await page.waitForTimeout( 300 );
		const liveGhost = await ghost.screenshot();
		await captureAt( ghostBox.x + 6, ghostBox.y + ghostBox.height / 2 );
		assert.match( await waitForToast( /Captured|couldn't/ ), /Captured "Ghost"/ );
		const ghostDocument = await styleTools<string>( `
			const read = () => document.querySelector( '[aria-label="States"] iframe' )?.getAttribute( "srcdoc" ) ?? "";
			await waitFor( () => read().includes( 'url("data:image/png' ), 8000 );
			return read();
		` );
		const ghostPreview = await page.context().newPage();
		await ghostPreview.setViewportSize( { width: 1200, height: 800 } );
		await ghostPreview.setContent( ghostDocument );
		const capturedGhost = await ghostPreview.locator( "body > :first-child" ).screenshot();
		const difference = await imageDifference( ghostPreview, liveGhost, capturedGhost, {
			tolerance: 24,
			maxShift: 1
		} );
		await ghostPreview.close();
		assert.ok(
			difference.differing <= difference.pixels * 0.02,
			`a translucent component shows the page behind it (${JSON.stringify( difference )})`
		);

		const badge = await page.locator( "#badge" ).boundingBox();
		if ( !badge ) throw new Error( "No badge" );
		await captureAt( badge.x + badge.width - 6, badge.y + badge.height / 2 );
		assert.match( await waitForToast( /Captured|couldn't/ ), /Captured "Badge"/ );
		const withAssets = await styleTools<{ css: string; assets: string; preview: string }>( `
			const assetsGroup = () => [ ...document.querySelectorAll( ".groupTitle" ) ]
				.find( ( title ) => title.textContent.trim() === "Assets" )?.parentElement;
			await waitFor( assetsGroup, 8000 );
			return {
				css: document.querySelector( '.components pre[aria-label="CSS code"]' ).textContent,
				assets: assetsGroup().textContent,
				preview: document.querySelector( '[aria-label="States"] iframe' ).getAttribute( "srcdoc" )
			};
		` );
		assert.match(
			withAssets.css,
			/url\("assets\/fixture-sans-400-normal\.woff2"\)/,
			"the font the component uses is kept, pointing at its saved file"
		);
		assert.match(
			withAssets.css,
			/url\("assets\/tile\.png"\)/,
			"and so is its background image"
		);
		assert.doesNotMatch(
			withAssets.css,
			/fixture-sans-(bold|cyrillic|700)|U\+0?400/i,
			"font faces it never draws with are left out"
		);
		assert.match( withAssets.assets, /fixture-sans-400-normal\.woff2/ );
		assert.match( withAssets.assets, /tile\.png/, "the Assets section lists both files" );
		assert.match(
			withAssets.preview,
			/data:font\/woff2;base64,/,
			"the preview embeds the font"
		);
		assert.match( withAssets.preview, /data:image\/png;base64,/, "and the image" );
	},
	"capture-fidelity.html"
);
