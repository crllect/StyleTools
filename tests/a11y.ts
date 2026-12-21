import assert from "node:assert/strict";
import { runTest } from "./harness.ts";

await runTest(
	"a11y",
	async ( { page, settle, inPanel, openStyleTools } ) => {
		const styleTools = await openStyleTools();
		const unnamed = ( root: string ) => `
			return [ ...${root}.querySelectorAll( "button, input, select" ) ]
				.filter( ( control ) => {
					const named = control.getAttribute( "aria-label" ) || control.title || control.textContent.trim();
					const labelled = control.closest( "label" ) || control.getAttribute( "aria-labelledby" );
					return !named && !labelled;
				} )
				.map( ( control ) => control.outerHTML.slice( 0, 80 ) );
		`;

		const cta = await page.locator( ".cta" ).boundingBox();
		if ( !cta ) throw new Error( "No .cta" );
		await page.mouse.click( cta.x + 5, cta.y + 5 );
		await settle();
		for (
			const view of [
				"Home",
				"Inspect",
				"Measure",
				"Components",
				"Colors",
				"Motion",
				"Page",
				"Changes",
				"Tokens"
			]
		) {
			await styleTools.view( view );
			await page.waitForTimeout( 400 );
			assert.deepEqual(
				await styleTools<string[]>( unnamed( "document" ) ),
				[],
				`every control in ${view} has a name`
			);
		}
		await styleTools( `
			const select = await waitFor( () => document.querySelector( "[aria-label='Tools'] button[aria-label='Select']" ) );
			if ( select.getAttribute( "aria-pressed" ) !== "true" ) select.click();
			await waitFor( () => select.getAttribute( "aria-pressed" ) === "true" );
		` );
		await page.mouse.move( cta.x + cta.width / 2, cta.y + cta.height / 2 );
		await page.waitForTimeout( 1000 );
		await inPanel(
			`await waitFor( () => panel.querySelector( ".stackPicker:not([hidden]) .stackItem" ) );`
		);
		assert.deepEqual(
			await inPanel<string[]>( unnamed( "panel" ) ),
			[],
			"every control StyleTools puts on the page has a name"
		);

		const selectedView = await styleTools<string>( `
			const tablist = document.querySelector( "[role='tablist']" );
			const current = tablist.querySelector( "[aria-selected='true']" );
			current.focus();
			current.dispatchEvent( new KeyboardEvent( "keydown", { key: "ArrowLeft", bubbles: true } ) );
			await new Promise( ( resolve ) => setTimeout( resolve, 100 ) );
			return document.activeElement.textContent + " " + tablist.querySelector( "[aria-selected='true']" ).textContent;
		` );
		assert.equal(
			selectedView,
			"Changes Changes",
			"arrow keys move between views and keep focus"
		);

		await styleTools.view( "Inspect" );
		const state = await styleTools<string>( `
			const group = await waitFor( () => document.querySelector( "[aria-label='States'] [role='radiogroup']" ) );
			const checked = group.querySelector( "[aria-checked='true']" );
			if ( checked.tabIndex !== 0 ) return "checked radio is not the tab stop";
			checked.focus();
			checked.dispatchEvent( new KeyboardEvent( "keydown", { key: "ArrowRight", bubbles: true } ) );
			await waitFor( () => group.querySelector( "[aria-checked='true']" )?.textContent === "Hover" );
			return document.activeElement.textContent;
		` );
		assert.equal( state, "Hover", "arrow keys pick the next state" );
		await styleTools( `byText( "[aria-label='States'] button", "Default" ).click();` );
	},
	"page.html"
);
