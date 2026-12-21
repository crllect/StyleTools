import assert from "node:assert/strict";
import { runTest } from "./harness.ts";

await runTest( "page", async ( { page, settle, inPanel, openStyleTools } ) => {
	const styleTools = await openStyleTools();
	const text = async () => {
		await page.waitForTimeout( 500 );
		return styleTools.text();
	};
	const click = async ( selector: string, label: string ) => {
		await styleTools(
			`( await waitFor( () => byText( ${JSON.stringify( selector )}, ${
				JSON.stringify( label )
			} ) ) ).click();`
		);
		await settle();
	};
	const computed = ( selector: string, property: string ) =>
		page.evaluate<string>(
			`getComputedStyle( document.querySelector( "${selector}" ) ).${property}`
		);
	const cornerPixels = () =>
		page.screenshot( { clip: { x: 300, y: 200, width: 60, height: 20 } } );

	await styleTools.view( "Page" );
	await settle();
	const scanned = await text();
	assert.match( scanned, /Fixture Sans 400.*\(not loaded\)/ );
	assert.match( scanned, /Georgia 700/ );
	assert.match( scanned, /div\.tooWide 200px past the edge/ );

	await click( "label", "Outline every element" );
	assert.match( await computed( "#box", "outlineStyle" ), /solid/ );

	await click( "label", "Disable page CSS" );
	assert.equal( await computed( "#box", "position" ), "static" );
	await click( "label", "Disable page CSS" );
	assert.equal( await computed( "#box", "position" ), "absolute" );

	const withoutGrid = await cornerPixels();
	await click( "label", "Baseline grid every" );
	assert.ok( !withoutGrid.equals( await cornerPixels() ), "the baseline grid is drawn" );
	assert.ok(
		await inPanel<boolean>( `
			const canvas = panel.querySelector( "canvas.overlay" );
			const scale = canvas.width / canvas.clientWidth;
			const alphaAt = ( x, y ) => canvas.getContext( "2d" ).getImageData( x * scale, y * scale, 1, 1 ).data[3];
			return alphaAt( 16, 300 ) > 0 && alphaAt( 20, 300 ) === 0;
		` ),
		"the grid has vertical lines too"
	);
	await page.screenshot( { path: "artifacts/page.png" } );

	assert.doesNotMatch( scanned, /Breakpoints/i, "breakpoints are gone" );
	await styleTools( `document.querySelector( "details.pageList summary" ).click();` );
	await settle();
	assert.match( await text(), /999 span\.stackChild/, "the page-wide list opens on demand" );

	await click( "button", "Explain an element" );
	await page.mouse.click( 520, 570 );
	await settle();
	const applies = await text();
	assert.match( applies, /Element span\.stackChild z-index 999 /, "shows the z-index" );
	assert.match(
		applies,
		/Trapped in div\.stack Competes/,
		"names the ancestor that traps it"
	);
	assert.match( applies, /div\.stack auto opacity: 0\.9/, "and why that ancestor is a context" );
	assert.match(
		applies,
		/Competes with, top first 1 in div\.stack 999 span\.stackChild ← this one/,
		"lists only what it competes with, in its own context"
	);

	await click( "button", "Explain an element" );
	await page.mouse.click( 580, 570 );
	await settle();
	assert.match(
		await text(),
		/z-index 5 Fix position: relative/,
		"an ignored z-index comes with the fix"
	);

	await styleTools.view( "Home" );
	await click( "[aria-label='This page'] button", "Reset" );
	await settle();
	assert.equal( await computed( "#box", "outlineStyle" ), "none" );
	assert.ok( withoutGrid.equals( await cornerPixels() ), "grids are removed" );
} );
