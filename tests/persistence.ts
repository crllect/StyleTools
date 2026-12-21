import assert from "node:assert/strict";
import { runTest } from "./harness.ts";

await runTest( "persistence", async ( { page, settle, openStyleTools } ) => {
	const styleTools = await openStyleTools();
	const computed = ( selector: string, property: string ) =>
		page.evaluate<string>(
			`getComputedStyle( document.querySelector( "${selector}" ) ).${property}`
		);
	const layerIsOn = async () => await page.locator( "style-tools" ).count() === 1;
	const click = async ( selector: string, label: string ) => {
		await styleTools(
			`( await waitFor( () => byText( ${JSON.stringify( selector )}, ${
				JSON.stringify( label )
			} ) ) ).click();`
		);
		await settle();
	};
	const isKept = async () => {
		await styleTools.view( "Home" );
		return styleTools<string>(
			`return String( ( await waitFor( () => byText( "label", "Keep on reload" ) ) ).querySelector( "input" ).checked );`
		);
	};
	const toggleKeep = async () => {
		await styleTools.view( "Home" );
		await click( "label", "Keep on reload" );
	};
	const slowedOnSavedClock = async () => {
		const elapsed = await page.evaluate<number>( "window.elapsedOnSavedNow()" );
		return elapsed > 30 && elapsed < 80;
	};
	const reloadAndWait = async () => {
		await page.reload();
		await page.waitForTimeout( 1800 );
	};

	await toggleKeep();
	await styleTools.view( "Tokens" );
	await styleTools( `
		const input = await waitFor( () => document.querySelector( 'input[aria-label="--brand"]' ) );
		input.value = "#ff0000";
		input.dispatchEvent( new Event( "change", { bubbles: true } ) );
	` );
	await styleTools.view( "Page" );
	await click( "label", "Outline every element" );
	await styleTools.view( "Motion" );
	await click( ".miniButton", "0.1×" );
	await page.waitForTimeout( 1300 );

	await reloadAndWait();
	assert.ok( await layerIsOn(), "StyleTools comes back after a reload" );
	assert.equal( await isKept(), "true" );
	await page.waitForTimeout( 600 );
	assert.equal( await computed( ".cta", "backgroundColor" ), "rgb(255, 0, 0)" );
	assert.match( await computed( "#box", "outlineStyle" ), /solid/ );
	assert.deepEqual(
		await page.evaluate<number[]>(
			"document.getAnimations().map( ( animation ) => animation.playbackRate )"
		),
		[ 0.1, 0.1, 0.1 ]
	);
	assert.ok( await slowedOnSavedClock(), "clocks are hooked before the page's library loads" );

	await reloadAndWait();
	assert.ok( await layerIsOn(), "state survives a second reload" );
	assert.equal( await computed( ".cta", "backgroundColor" ), "rgb(255, 0, 0)" );

	await toggleKeep();
	await reloadAndWait();
	assert.ok(
		await layerIsOn(),
		"with the StyleTools tab open in DevTools, StyleTools comes back anyway"
	);
	assert.equal(
		await computed( ".cta", "backgroundColor" ),
		"rgb(51, 102, 255)",
		"but nothing is kept once the toggle is off"
	);
} );
