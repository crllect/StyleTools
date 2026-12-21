import assert from "node:assert/strict";
import { eventually, runTest } from "./harness.ts";

const blue = "rgb(0, 0, 255)";

await runTest(
	"framesKeep",
	async ( { page, settle, openStyleTools, closeDevtools, inPopup } ) => {
		const styleTools = await openStyleTools();
		const changesFrame = () => {
			const frame = page.frames().find( ( candidate ) =>
				candidate.url().includes( "changes-frame.html" )
			);
			if ( !frame ) throw new Error( "No changes frame" );
			return frame;
		};
		const color = () =>
			changesFrame().evaluate<string>(
				`getComputedStyle( document.getElementById( "frame-button" ) ).color`
			);
		const setFrameAccent = async ( value: string ) => {
			await styleTools.view( "Inspect" );
			await page.mouse.move( 424, 84 );
			await settle();
			await page.mouse.click( 424, 84 );
			await settle();
			await styleTools( `
				const port = chrome.runtime.connect( { name: "sidePanel" } );
				port.postMessage( { kind: "setVariable", scope: "element", name: "--frame-accent", value: ${
				JSON.stringify( value )
			}, tabId: chrome.devtools.inspectedWindow.tabId } );
				await new Promise( ( resolve ) => setTimeout( resolve, 100 ) );
				port.disconnect();
			` );
			await settle();
		};

		await styleTools.view( "Home" );
		await styleTools(
			`( await waitFor( () => byText( "label", "Keep on reload" ) ) ).querySelector( "input" ).click();`
		);
		await settle();
		await setFrameAccent( "#0000ff" );
		assert.equal(
			await eventually( color, ( value ) => value === blue ),
			blue,
			"the frame edit applies"
		);
		await page.waitForTimeout( 1500 );
		await closeDevtools();
		await page.reload();
		await page.waitForTimeout( 2500 );
		assert.equal(
			await color(),
			blue,
			"the frame edit comes back after a reload with DevTools closed"
		);
		assert.equal(
			await page.evaluate( `document.querySelectorAll( "style-tools" ).length` ),
			0,
			"nothing is shown on the page"
		);

		await inPopup( `
			const toggle = await waitFor( () =>
				[ ...document.querySelectorAll( "label.switch" ) ]
					.find( ( label ) => label.textContent.includes( "Premature injection" ) )
			);
			const input = toggle.querySelector( "input" );
			if ( input.checked ) input.click();
			await waitFor( () => !input.checked );
			return true;
		` );
		await page.reload();
		await page.waitForTimeout( 2500 );
		assert.equal(
			await color(),
			"rgb(0, 170, 85)",
			"with Premature injection off, a reload with DevTools closed does not touch the page"
		);
		assert.equal(
			await page.evaluate( `document.querySelectorAll( "style-tools" ).length` ),
			0,
			"and nothing is shown"
		);
	},
	"changes-frames.html",
	120_000
);
