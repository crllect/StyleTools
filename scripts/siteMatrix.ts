import { openTestSession } from "../tests/harness.ts";
import { settleMsOf, sitesMatching } from "./matrixSites.ts";

const only = process.argv.slice( 2 );
const defaultSettleMs = 5000;
const results: string[] = [];

const check = async ( url: string ) => {
	const session = await openTestSession( url );
	const started = Date.now();
	try {
		const { page, inPanel } = session;
		await page.waitForTimeout( settleMsOf( url, defaultSettleMs ) );
		const styleTools = await session.openStyleTools();
		await page.waitForTimeout( 1000 );
		await page.keyboard.press( "v" );
		await page.mouse.move( 600, 300, { steps: 3 } );
		await page.waitForTimeout( 400 );
		await page.mouse.click( 600, 300 );
		await page.waitForTimeout( 1200 );
		const inspect = await styleTools<string>(
			`return document.querySelector( ".selectionHeader" )?.innerText.replace( /\\s+/g, " " ) ?? "nothing selected";`
		);
		await styleTools.view( "Tokens" );
		await page.waitForTimeout( 2500 );
		const tokens = await styleTools<string>(
			`return document.querySelector( ".tokens .muted.small" )?.textContent ?? "no token summary";`
		);
		await page.keyboard.press( "c" );
		await page.mouse.move( 600, 300, { steps: 2 } );
		await page.waitForTimeout( 400 );
		await page.mouse.click( 600, 300 );
		const capture = await inPanel<string>( `
			for ( let attempt = 0; attempt < 120; attempt++ ) {
				const text = panel.querySelector( ".toast" ).textContent;
				if ( /Captured|couldn't/.test( text ) ) return text;
				await new Promise( ( resolve ) => setTimeout( resolve, 50 ) );
			}
			return "no capture";
		` );
		results.push(
			`ok   ${url}\n     inspect: ${
				inspect.slice( 0, 90 )
			}\n     tokens: ${tokens}\n     capture: ${capture}\n     ${Date.now() - started} ms`
		);
	} catch ( error ) {
		results.push( `FAIL ${url}\n     ${String( error ).slice( 0, 300 )}` );
	} finally {
		await session.close();
	}
};

for ( const url of sitesMatching( only ) ) {
	await check( url );
	console.log( results.at( -1 ) );
}
