import assert from "node:assert/strict";
import { openTestSession, scrubRowScript } from "./harness.ts";

const session = await openTestSession( "devtools-first.html" );
const timeout = setTimeout( () => {
	console.error( "timeout devtoolsFirst" );
	void session.close().finally( () => process.exit( 1 ) );
}, 90_000 );

try {
	const { page, settle, inPanel, openStyleTools } = session;
	assert.equal(
		await page.locator( "style-tools" ).count(),
		0,
		"nothing is on the page before DevTools asks"
	);
	const styleTools = await openStyleTools();
	await page.waitForTimeout( 800 );
	assert.equal(
		await page.locator( "style-tools" ).count(),
		1,
		"opening the StyleTools tab turns StyleTools on for the page"
	);
	assert.deepEqual(
		await inPanel<string[]>( `
			return [ ...panel.children ]
				.filter( ( element ) => !element.hidden && getComputedStyle( element ).display !== "none" )
				.filter( ( element ) => !element.matches( "canvas.overlay, .shield" ) )
				.map( ( element ) => element.className );
		` ),
		[],
		"the tools live in DevTools, so only overlays go on the page"
	);

	const text = async () => {
		await page.waitForTimeout( 300 );
		return styleTools.text();
	};
	const selected = () =>
		styleTools<string>(
			`return document.querySelector( ".selectionHeader .selector" )?.textContent ?? "";`
		);

	const badge = await page.locator( ".badge" ).boundingBox();
	if ( !badge ) throw new Error( "No badge" );
	await page.mouse.click( badge.x + 20, badge.y + 20 );
	await settle();
	await styleTools(
		`await waitFor( () => document.querySelector( "[aria-label='Variables']" ) );`
	);
	const variables = await styleTools<{ name: string; depth: string }[]>( `
		return [ ...document.querySelectorAll( "[aria-label='Variables'] .tokenRow" ) ].map( ( row ) => ( {
			name: row.querySelector( ".tokenPath" ).textContent,
			depth: row.style.getPropertyValue( "--depth" )
		} ) );
	` );
	assert.deepEqual(
		variables,
		[ { name: "--brand", depth: "0" }, { name: "--accent", depth: "1" } ],
		"the element's variables are listed, aliases under what they point to"
	);
	assert.deepEqual(
		await styleTools<{ name: string; definedIn: string; uses: string }[]>( `
			const rows = () => [ ...document.querySelectorAll( "[aria-label='Variables'] .tokenRow" ) ];
			await waitFor( () => rows().every( ( row ) => row.querySelector( ".countButton" ) ), 5000 );
			return rows().map( ( row ) => ( {
				name: row.querySelector( ".tokenPath" ).textContent,
				definedIn: row.querySelector( ".tokenSource" )?.textContent ?? "",
				uses: row.querySelector( ".countButton" ).textContent.trim()
			} ) );
		` ),
		[
			{ name: "--brand", definedIn: ":root in <style>", uses: "1 use" },
			{ name: "--accent", definedIn: ":root in <style>", uses: "1 use" }
		],
		"each variable says where it is defined and how many elements use it"
	);
	assert.match(
		await styleTools<string>( `
			await waitFor( () => /pulse/.test( document.querySelector( "[aria-label='Timeline']" )?.innerText ?? "" ) );
			return document.querySelector( "[aria-label='Timeline']" ).innerText.replace( /\\s+/g, " " );
		` ),
		/pulse CSS animation - div\.badge - 2\.00 s - loops/,
		"and its animations"
	);
	assert.match( await text(), /To parent 16px, 148px, 16px, 16px/, "distances to the parent" );
	assert.match( await text(), /Next 12px ↔ div\.label/, "and to the next sibling" );

	await styleTools( `
		const input = document.querySelector( 'input[aria-label="--accent"]' );
		input.value = "#ff0000";
		input.dispatchEvent( new Event( "change", { bubbles: true } ) );
	` );
	await settle();
	assert.equal(
		await page.evaluate<string>(
			`getComputedStyle( document.querySelector( ".badge" ) ).backgroundColor`
		),
		"rgb(255, 0, 0)",
		"editing a variable from the element's view changes the page"
	);
	assert.equal(
		await page.evaluate<string>(
			`getComputedStyle( document.querySelector( ".label" ) ).getPropertyValue( "--accent" ).trim()`
		),
		"#2563eb",
		"only for that element"
	);

	await styleTools( scrubRowScript( "pulse", 0.5 ) );
	const time = await page.evaluate<number>( `document.getAnimations()[0].currentTime` );
	assert.ok(
		( time % 2000 ) >= 995 && ( time % 2000 ) < 1400,
		`scrubbing from the element's view works (${time})`
	);

	await styleTools( `
		[ ...document.querySelectorAll( "[aria-label='Tree'] .treeItem" ) ].find( ( item ) => /card/.test( item.textContent ) ).click();
	` );
	await settle();
	await page.waitForTimeout( 300 );
	assert.match( await selected(), /div\.card/, "the tree selects the parent in one click" );
	await styleTools( `
		[ ...document.querySelectorAll( "[aria-label='Tree'] .treeItem" ) ].find( ( item ) => /label/.test( item.textContent ) ).click();
	` );
	await page.waitForTimeout( 500 );
	assert.match( await selected(), /div\.label/, "and a child" );
	console.log( "pass devtoolsFirst" );
} finally {
	clearTimeout( timeout );
	await session.close();
}
