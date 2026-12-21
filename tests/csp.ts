import assert from "node:assert/strict";
import { runTest } from "./harness.ts";

const strictPolicy =
	"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'";

await runTest(
	"csp",
	async ( { page, settle, drag, openStyleTools } ) => {
		const styleTools = await openStyleTools();
		const text = async () => {
			await page.waitForTimeout( 350 );
			return styleTools.text();
		};
		const computed = ( selector: string, property: string ) =>
			page.evaluate<string>(
				`getComputedStyle( document.querySelector( "${selector}" ) ).${property}`
			);

		await styleTools.view( "Measure" );
		await page.keyboard.press( "m" );
		await settle();
		await drag( [ 700, 500 ], [ 900, 550 ] );
		assert.match( await text(), /Width 200px/, "measuring works under a strict policy" );

		await styleTools.view( "Tokens" );
		await styleTools( `
			const input = await waitFor( () => document.querySelector( 'input[aria-label="--brand"]' ) );
			input.value = "#ff0000";
			input.dispatchEvent( new Event( "change", { bubbles: true } ) );
		` );
		await page.waitForTimeout( 600 );
		assert.equal(
			await computed( ".cta", "backgroundColor" ),
			"rgb(255, 0, 0)",
			"injected styles apply despite style-src"
		);

		await page.keyboard.press( "v" );
		await settle();
		const cta = await page.locator( ".cta" ).boundingBox();
		if ( !cta ) throw new Error( "No .cta" );
		await page.mouse.click( cta.x + cta.width / 2, cta.y + cta.height / 2 );
		await styleTools.view( "Inspect" );
		assert.match(
			await styleTools<string>( `
				await waitFor( () => /Contrast/.test( document.body.innerText ) );
				return document.body.innerText.replace( /\\s+/g, " " );
			` ),
			/Contrast \d+\.\d\d:1/,
			"the WebAssembly color engine still answers"
		);

		await styleTools.view( "Motion" );
		await styleTools( `( await waitFor( () => byText( ".miniButton", "0.1×" ) ) ).click();` );
		await settle();
		const elapsed = await page.evaluate<number>( `( async () => {
		const start = performance.now();
		await new Promise( ( resolve ) => setTimeout( resolve, 500 ) );
		return performance.now() - start;
	} )()` );
		assert.ok(
			elapsed > 30 && elapsed < 80,
			`main-world clocks are scaled under CSP (${elapsed}ms)`
		);
	},
	`page.html?csp=${encodeURIComponent( strictPolicy )}`
);
