import assert from "node:assert/strict";
import { runTest } from "./harness.ts";
import { imageDifference } from "./imageDifference.ts";

type Layout = { parts: number[][]; light: { height: number; color: string; size: string } };

const measureCard = ( width: number | null ) =>
	`( () => {
		const card = document.querySelector( ".pin-card" );
		if ( ${width === null ? "false" : "true"} ) card.style.width = "${width}px";
		const box = card.getBoundingClientRect();
		const halves = ( value ) => Math.round( value * 2 ) / 2;
		const parts = [ ...card.children ].map( ( child ) => {
			const rect = child.getBoundingClientRect();
			return [ rect.left - box.left, rect.top - box.top, rect.width, rect.height ].map( halves );
		} );
		const light = card.querySelector( "p > span" );
		const style = getComputedStyle( light );
		return {
			parts,
			light: { height: halves( light.getBoundingClientRect().height ), color: style.color, size: style.fontSize }
		};
	} )()`;

await runTest(
	"captureAuthored",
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
		const previewDocument = ( name: string ) =>
			styleTools<string>( `
				await waitFor( () => document.querySelector( ".components" )?.dataset.name === ${
				JSON.stringify( name )
			} );
				return document.querySelector( '[aria-label="States"] iframe' ).getAttribute( "srcdoc" );
			` );
		const openPreview = async ( document: string ) => {
			const preview = await page.context().newPage();
			await preview.setViewportSize( { width: 1200, height: 800 } );
			await preview.setContent( document );
			return preview;
		};

		const liveAt = await page.evaluate<Layout>( measureCard( null ) );
		const liveWider = await page.evaluate<Layout>( measureCard( 380 ) );
		await page.evaluate(
			`document.querySelector( ".pin-card" ).style.removeProperty( "width" )`
		);
		await settle();

		const card = await page.locator( "#pin" ).boundingBox();
		if ( !card ) throw new Error( "No pin card" );
		await captureAt( card.x + 6, card.y + card.height - 6 );
		assert.match( await waitForToast( /Captured|couldn't/ ), /Captured "Pin card"/ );
		await styleTools.view( "Components" );
		const cardDocument = await previewDocument( "Pin card" );

		assert.match(
			cardDocument,
			/id="glyph-fill"/,
			"a gradient inside the capture keeps its id"
		);
		assert.match( cardDocument, /id="glyph-mask"/, "and so does a mask" );
		assert.match(
			cardDocument,
			/stop-color="rgb\(244, 63, 94\)"/,
			"a stop colored by a class keeps its color"
		);
		assert.match(
			cardDocument,
			/stop-color="rgb\(37, 99, 235\)"/,
			"a stop colored inline keeps its color"
		);
		assert.doesNotMatch(
			cardDocument,
			/<svg class="[^"]*"[^>]* width="24"[^>]*fill="none"/,
			"an attribute the class overrides is removed"
		);
		assert.match( cardDocument, /\bv4\.3\b/, "neighbouring text nodes stay one word" );
		const pinRule = /\{[^{}]*#22c55e[^{}]*\}/.exec( cardDocument )?.[0] ?? "";
		assert.match(
			pinRule,
			/top: 4px;[^}]*left: 4px;/,
			"a var() inset keeps the sides it sets"
		);
		assert.doesNotMatch(
			pinRule,
			/right|bottom|inset/,
			"and drops the sides it leaves auto"
		);

		const cardPreview = await openPreview( cardDocument );
		const capturedAt = await cardPreview.evaluate<Layout>( measureCard( null ) );
		const capturedWider = await cardPreview.evaluate<Layout>( measureCard( 380 ) );
		const capturedPlainFill = await cardPreview.evaluate<string>(
			`getComputedStyle( document.querySelector( ".pin-card > svg:nth-of-type(2)" ) ).fill`
		);
		await cardPreview.close();
		assert.deepEqual(
			capturedAt.parts,
			liveAt.parts,
			"every part sits where it sat on the page"
		);
		assert.deepEqual(
			capturedWider.parts,
			liveWider.parts,
			"and still does when the card is 60px wider"
		);
		assert.deepEqual(
			capturedAt.light,
			liveAt.light,
			"text that resets an inherited value keeps its own value"
		);
		assert.equal(
			capturedPlainFill,
			"rgb(22, 163, 74)",
			"an SVG attribute with no CSS over it still paints"
		);

		await page.mouse.move( 5, 5 );
		await page.waitForTimeout( 300 );
		const code = page.locator( "#code" );
		const liveCode = await code.screenshot();
		const codeBox = await code.boundingBox();
		if ( !codeBox ) throw new Error( "No code block" );
		await captureAt( codeBox.x + codeBox.width - 20, codeBox.y + 4 );
		assert.match( await waitForToast( /Captured|couldn't/ ), /Captured "Code lines"/ );
		const codeDocument = await previewDocument( "Code lines" );
		const codePreview = await openPreview( codeDocument );
		const lineClasses = await codePreview.evaluate<string[]>(
			`[ ...new Set( [ ...document.querySelectorAll( ".code > span" ) ].map( ( line ) => line.className ) ) ]`
		);
		const capturedCode = await codePreview.locator( ".code" ).screenshot();
		const difference = await imageDifference( codePreview, liveCode, capturedCode, {
			tolerance: 24,
			maxShift: 1
		} );
		await codePreview.close();
		assert.equal( lineClasses.length, 1, "counter lines share one class" );
		assert.ok(
			difference.sameSize && difference.differing <= difference.pixels * 0.005,
			`counter line numbers sit beside their lines (${JSON.stringify( difference )})`
		);

		await page.mouse.move( 5, 5 );
		await page.waitForTimeout( 300 );
		const signIn = page.locator( "#signin" );
		const liveSignIn = await signIn.screenshot();
		const signInBox = await signIn.boundingBox();
		if ( !signInBox ) throw new Error( "No sign in link" );
		await captureAt( signInBox.x + 6, signInBox.y + signInBox.height / 2 );
		assert.match( await waitForToast( /Captured|couldn't/ ), /Captured "Sign in"/ );
		const signInDocument = await previewDocument( "Sign in" );
		assert.match(
			signInDocument,
			/id="cutout-mask"/,
			"a mask a sibling refers to keeps its id"
		);
		assert.match(
			signInDocument,
			/<text[^>]*font-weight="800"/,
			"text inside a mask keeps the font its class gave it"
		);
		const signInPreview = await openPreview( signInDocument );
		const capturedSignIn = await signInPreview.locator( "[aria-label='Sign in']" ).screenshot();
		const signInDifference = await imageDifference(
			signInPreview,
			liveSignIn,
			capturedSignIn,
			{ tolerance: 24, maxShift: 1 }
		);
		await signInPreview.close();
		assert.ok(
			signInDifference.sameSize
				&& signInDifference.differing <= signInDifference.pixels * 0.01,
			`a label cut out of an absolute SVG by a mask still shows (${
				JSON.stringify( signInDifference )
			})`
		);
	},
	"capture-authored.html"
);
