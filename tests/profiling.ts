import assert from "node:assert/strict";
import { eventually, runTest } from "./harness.ts";

await runTest(
	"profiling",
	async ( { page, openStyleTools } ) => {
		const styleTools = await openStyleTools();
		await styleTools.view( "Record" );
		const buildLabel = () =>
			styleTools<string>(
				`return document.querySelector( 'input[aria-label="Build label"]' )?.value ?? "";`
			);
		assert.equal(
			await eventually( buildLabel, ( value ) => value === "build-42" ),
			"build-42",
			"the build label is filled from the page's version meta tag"
		);
		const profileOnce = async ( label: string ) => {
			await styleTools( `
				const input = await waitFor( () => document.querySelector( 'input[aria-label="Build label"]' ) );
				input.value = ${JSON.stringify( label )};
				input.dispatchEvent( new Event( "input", { bubbles: true } ) );
				( await waitFor( () => byText( "button", "Start recording" ) ) ).click();
				await waitFor( () => byText( "button", "Stop" ) );
			` );
			await page.waitForTimeout( 300 );
			await page.click( "#work" );
			await page.waitForTimeout( 1200 );
			return styleTools<string>( `
				byText( "button", "Stop" ).click();
				for ( let attempt = 0; attempt < 200; attempt++ ) {
					await new Promise( ( resolve ) => setTimeout( resolve, 100 ) );
					const status = document.querySelector( "[aria-live]" )?.textContent ?? "";
					if ( /Saved|navigated/.test( status ) ) break;
				}
				return document.body.innerText.replace( /\\s+/g, " " );
			` );
		};

		const first = await profileOnce( "first" );
		assert.match( first, /Saved/ );
		assert.match(
			first,
			/Slowest frame \d{3} ms - slowWork in .*slow\.js/,
			"the slow script is attributed to its function and file"
		);
		assert.match(
			first,
			/WebAssembly loaded 1/i,
			"the wasm module loaded during the session is found"
		);
		assert.match(
			first,
			/Interaction to next paint \d+ ms/i,
			"the click is measured as an interaction"
		);
		assert.match( first, /Unused CSS rules 50/i, "unused CSS is counted" );
		assert.match(
			first,
			/Time per function Function File Time slowWork slow\.js \d+ ms/i,
			"long frame scripts add up per function"
		);

		const second = await profileOnce( "second" );
		assert.match( second, /Profiles 2/i );

		const reportPromise = page.context().waitForEvent( "page" );
		await styleTools( `
			for ( const box of document.querySelectorAll( 'input[aria-label^="Compare "]' ) ) box.click();
			byText( "button", "Compare" ).click();
		` );
		const report = await reportPromise;
		await report.waitForSelector( "table[aria-label='Comparison']" );
		const comparison = await report.locator( "table[aria-label='Comparison']" ).innerText();
		assert.match(
			comparison,
			/WebAssembly loaded\s+1\s+1\s+\+?0/,
			"two runs compare side by side"
		);
		assert.match( comparison, /second/, "with their build labels" );
		assert.match( comparison, /Change/ );
		const functionComparison = await report
			.locator( "table[aria-label='Time per function']" )
			.innerText();
		assert.match(
			functionComparison,
			/slowWork in .*slow\.js\s+\d+ ms\s+\d+ ms/,
			"a function in both profiles compares side by side"
		);
		await report.close();

		await styleTools( `
			const input = document.querySelector( 'input[aria-label="Build label"]' );
			input.value = "mine";
			input.dispatchEvent( new Event( "input", { bubbles: true } ) );
		` );
		await page.reload();
		await page.waitForTimeout( 1500 );
		assert.equal( await buildLabel(), "mine", "a typed build label survives a reload" );

		const afterSweep = await styleTools<
			{ removed: number; profiles: string[]; rips: string[] }
		>( `
			const root = await navigator.storage.getDirectory();
			const sites = await root.getDirectoryHandle( "sites", { create: true } );
			const site = await sites.getDirectoryHandle( "old.example", { create: true } );
			const writeOld = async ( folder, kind ) => {
				const run = await ( await site.getDirectoryHandle( folder, { create: true } ) )
					.getDirectoryHandle( "2020-01-01T00-00-00", { create: true } );
				const writable = await ( await run.getFileHandle( "meta.json", { create: true } ) ).createWritable();
				await writable.write( JSON.stringify( { id: "2020-01-01T00-00-00", url: "", title: "", label: "", createdAt: Date.now() - 4 * 86400000, kind } ) );
				await writable.close();
			};
			await writeOld( "profiles", "profile" );
			await writeOld( "rips", "rip" );
			const removed = await chrome.runtime.sendMessage( { type: "sweepArchive" } );
			const names = async ( folder ) => {
				const list = [];
				for await ( const [ name ] of ( await site.getDirectoryHandle( folder ) ).entries() ) list.push( name );
				return list;
			};
			return { removed, profiles: await names( "profiles" ), rips: await names( "rips" ) };
		` );
		assert.deepEqual(
			afterSweep,
			{ removed: 1, profiles: [], rips: [ "2020-01-01T00-00-00" ] },
			"an expired profile is deleted and a rip is not"
		);
	},
	"profile.html"
);
