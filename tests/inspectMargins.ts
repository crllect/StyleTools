import assert from "node:assert/strict";
import { runTest } from "./harness.ts";

await runTest( "inspectMargins", async ( { page, settle, openStyleTools } ) => {
	const inStyleTools = await openStyleTools();
	await inStyleTools.view( "Inspect" );

	const panelTextMatching = ( pattern: RegExp ) =>
		inStyleTools<string>( `
			const pattern = new RegExp( ${JSON.stringify( pattern.source )} );
			const read = () => document.body.innerText.replace( /\\s+/g, " " );
			for ( let attempt = 0; attempt < 80 && !pattern.test( read() ); attempt++ ) {
				await new Promise( ( resolve ) => setTimeout( resolve, 50 ) );
			}
			return read();
		` );

	await page.mouse.click( 500, 40 );
	await settle();
	const centered = await panelTextMatching( /Margin 0px, 300px \(auto\)/ );
	assert.match(
		centered,
		/Margin 0px, 300px \(auto\) Padding/,
		"auto margins show the used px with auto after them"
	);
	assert.match( centered, /margin: 0px auto;/, "the Code block agrees" );
	assert.equal(
		await inStyleTools<string>( `
			const field = [ ...document.querySelectorAll( ".field" ) ].find( ( row ) => row.querySelector( ".fieldLabel" )?.textContent === "Margin" );
			return [ ...field.querySelectorAll( ".fieldValue .muted" ) ].map( ( muted ) => muted.textContent ).join( "," );
		` ),
		"auto",
		"auto is the muted part"
	);

	await page.mouse.click( 550, 120 );
	await settle();
	assert.match(
		await panelTextMatching( /Margin 0px, 0px, 0px, 500px \(auto\)/ ),
		/Margin 0px, 0px, 0px, 500px \(auto\) Padding/,
		"a flex item pushed by one auto margin keeps all four sides"
	);

	await page.mouse.click( 200, 200 );
	await settle();
	assert.match(
		await panelTextMatching( /Margin 40px, 0px, 0px, 100px \(10%\)/ ),
		/Margin 40px, 0px, 0px, 100px \(10%\) Padding/,
		"a percentage margin shows its CSS value like Width does"
	);

	await page.mouse.click( 10, 225 );
	await settle();
	assert.match(
		await panelTextMatching( /Padding 0px, 50px \(5%\)/ ),
		/Padding 0px, 50px \(5%\)/,
		"padding shows the used px with its CSS percentage"
	);

	await page.mouse.click( 10, 295 );
	await settle();
	assert.match(
		await panelTextMatching( /Margin 10px collapsed/ ),
		/Margin 10px collapsed/,
		"a margin that collapsed with its sibling says so"
	);

	await page.mouse.click( 10, 315 );
	await settle();
	assert.match(
		await panelTextMatching( /Max width 400px limits width/ ),
		/Max width 400px limits width/,
		"the limit that caps the box is marked"
	);

	await page.mouse.click( 510, 505 );
	await settle();
	assert.match(
		await panelTextMatching( /500px \(50%\)/ ),
		/500px \(50%\)/,
		"inset shows the used px with its CSS percentage"
	);

	await page.mouse.click( 500, 40 );
	await settle();
	await panelTextMatching( /Margin 0px, 300px \(auto\)/ );
	const fit = await inStyleTools<{ fieldRight: number; overflow: number }>( `
		const shell = document.querySelector( ".shell" );
		shell.style.right = ( innerWidth - 320 ) + "px";
		await new Promise( ( resolve ) => requestAnimationFrame( () => requestAnimationFrame( resolve ) ) );
		const field = [ ...document.querySelectorAll( ".field" ) ].find( ( row ) => row.querySelector( ".fieldLabel" )?.textContent === "Margin" );
		const body = document.querySelector( ".appBody" );
		const result = { fieldRight: field.querySelector( ".fieldValue" ).getBoundingClientRect().right, overflow: body.scrollWidth - body.clientWidth };
		shell.style.right = "";
		return result;
	` );
	assert.ok( fit.fieldRight <= 320, `the Margin value fits a 320px panel (${fit.fieldRight})` );
	assert.equal( fit.overflow, 0, "nothing scrolls sideways at 320px" );
}, "inspect-margins.html" );
