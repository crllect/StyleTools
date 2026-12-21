import assert from "node:assert/strict";
import { runTest } from "./harness.ts";

const budgets = { longestTaskMs: 250, selectMs: 1500, tokensMs: 4000, captureMs: 5000 };

await runTest(
	"hugeDom",
	async ( { page, settle, inPanel, openStyleTools } ) => {
		const styleTools = await openStyleTools();
		assert.ok(
			await page.evaluate<number>( "document.querySelectorAll( '*' ).length" ) > 20_000
		);
		await settle();
		await page.evaluate( "window.longTasks.length = 0" );
		for ( let step = 0; step < 30; step++ ) {
			await page.mouse.move( 100 + step * 20, 200 + ( step % 5 ) * 30 );
			await page.waitForTimeout( 16 );
		}
		await page.waitForTimeout( 300 );
		const longest = await page.evaluate<number>( "Math.max( 0, ...window.longTasks )" );
		console.log( `hover: longest task ${Math.round( longest )} ms` );
		assert.ok( longest < budgets.longestTaskMs, `hovering stays smooth (${longest} ms)` );

		const target = await page.locator( "#target" ).boundingBox();
		if ( !target ) throw new Error( "No target" );
		const selectStart = Date.now();
		await page.mouse.click( target.x + 10, target.y + 10 );
		await styleTools(
			`await waitFor( () => /Target/.test( document.querySelector( ".selectionHeader" )?.textContent ?? "" ) );`
		);
		const selectMs = Date.now() - selectStart;
		console.log( `select: ${selectMs} ms` );
		assert.ok( selectMs < budgets.selectMs, `selecting is quick (${selectMs} ms)` );

		const tokensStart = Date.now();
		await styleTools.view( "Tokens" );
		await styleTools( `
			for ( let attempt = 0; attempt < 400; attempt++ ) {
				if ( document.querySelector( ".tokenRow" ) ) return;
				await new Promise( ( resolve ) => setTimeout( resolve, 25 ) );
			}
			throw new Error( "Tokens never loaded: " + document.body.innerText.slice( 0, 600 ) );
		` );
		const tokensMs = Date.now() - tokensStart;
		console.log( `tokens: ${tokensMs} ms` );
		assert.ok( tokensMs < budgets.tokensMs, `the token scan finishes (${tokensMs} ms)` );

		await page.keyboard.press( "c" );
		await settle();
		await page.mouse.move( target.x + 10, target.y + 10, { steps: 2 } );
		await settle();
		const captureStart = Date.now();
		await page.mouse.click( target.x + 10, target.y + 10 );
		const toast = await inPanel<string>( `
			for ( let attempt = 0; attempt < 400; attempt++ ) {
				const text = panel.querySelector( ".toast" ).textContent;
				if ( /Captured|couldn't/.test( text ) ) return text;
				await new Promise( ( resolve ) => setTimeout( resolve, 25 ) );
			}
			return "";
		` );
		const captureMs = Date.now() - captureStart;
		console.log( `capture: ${captureMs} ms` );
		assert.match( toast, /Captured "Target"/ );
		assert.ok( captureMs < budgets.captureMs, `capturing is quick (${captureMs} ms)` );
	},
	"huge.html"
);
