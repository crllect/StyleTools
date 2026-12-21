import assert from "node:assert/strict";
import { openTestSession } from "./harness.ts";

const session = await openTestSession( "frame-nav.html" );
const timeout = setTimeout( () => {
	console.error( "timeout frameNavigation" );
	void session.close().finally( () => process.exit( 1 ) );
}, 90_000 );

try {
	const { page, settle, openPanel, openStyleTools, fixtureOrigin } = session;
	const button = { x: 40 + 60 + 80, y: 40 + 60 + 24 };
	await openPanel();
	const inStyleTools = await openStyleTools();
	const selectedName = ( pattern: RegExp ) =>
		inStyleTools<string>( `
			await waitFor( () => ${pattern}.test( document.body?.innerText ?? "" ) );
			return document.querySelector( ".selectionHeader .name" )?.textContent ?? "";
		` );
	const pickButton = async () => {
		await page.mouse.move( button.x, button.y );
		await settle();
		await page.mouse.click( button.x, button.y );
	};

	await pickButton();
	assert.equal(
		await selectedName( /First/ ),
		"First",
		"an iframe inside a shadow root can be inspected"
	);

	await page.evaluate( `window.navigateTab( "/frame-page.html?name=Second" )` );
	await page.waitForTimeout( 800 );
	assert.match(
		await inStyleTools<string>(
			`await waitFor( () => /Nothing selected/.test( document.body?.innerText ?? "" ) ); return document.body.innerText;`
		),
		/Nothing selected/,
		"a selection inside a frame clears when the frame navigates"
	);
	await pickButton();
	assert.equal(
		await selectedName( /Second/ ),
		"Second",
		"the navigated frame can be inspected right away"
	);

	const crossOrigin = fixtureOrigin.replace( "localhost", "127.0.0.1" );
	await page.evaluate( `window.navigateTab( "${crossOrigin}/frame-page.html?name=Third" )` );
	await page.waitForTimeout( 800 );
	await pickButton();
	assert.equal(
		await selectedName( /Third/ ),
		"Third",
		"including when it moves to another origin"
	);
	console.log( "pass frameNavigation" );
} finally {
	clearTimeout( timeout );
	await session.close();
}
