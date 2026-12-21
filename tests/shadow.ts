import assert from "node:assert/strict";
import { runTest } from "./harness.ts";

const createCard = `( () => {
	const card = document.createElement( "fancy-card" );
	card.className = "added";
	document.body.append( card );
	return [ card.shadowRoot === null, window.cardRootModes.at( -1 ) ];
} )()`;

const lastCardIsReallyOpen = `
	const cards = document.querySelectorAll( "fancy-card" );
	const card = cards[ cards.length - 1 ];
	return card.shadowRoot !== null && card.shadowRoot.mode === "open";
`;

await runTest(
	"shadow",
	async ( { page, inPanel, settle, openStyleTools } ) => {
		const styleTools = await openStyleTools();
		const text = async () => {
			await page.waitForTimeout( 300 );
			return styleTools.text();
		};
		const selected = async () => {
			await page.waitForTimeout( 300 );
			return styleTools<string>(
				`return document.querySelector( ".selectionHeader .selector" )?.textContent ?? "";`
			);
		};
		const click = async ( selector: string, label: string ) => {
			await styleTools(
				`( await waitFor( () => byText( ${JSON.stringify( selector )}, ${
					JSON.stringify( label )
				} ) ) ).click();`
			);
			await settle();
		};
		const inner = <Result>( expression: string ) =>
			inPanel<Result>( `
			const inner = chrome.dom.openOrClosedShadowRoot( document.querySelector( "fancy-card" ) ).querySelector( ".inner" );
			return ${expression};
		` );
		const press = async ( key: string ) => {
			await page.keyboard.press( key );
			await settle();
		};

		await styleTools.view( "Inspect" );
		await page.mouse.click( 330, 165 );
		await settle();
		assert.match( await selected(), /fancy-card ▸ div\.inner/ );
		assert.match(
			await text(),
			/In the closed shadow root of <fancy-card>/
		);
		assert.match( await text(), /#AA00FF/ );
		await press( "ArrowUp" );
		assert.equal( await selected(), "fancy-card", "Up leaves the shadow root to its host" );
		await press( "ArrowDown" );
		assert.match(
			await selected(),
			/fancy-card ▸ div\.inner/,
			"Down enters the shadow root and skips <style>"
		);

		await styleTools( `
			const input = await waitFor( () => document.querySelector( 'input[aria-label="--card-accent"]' ) );
			input.value = "#00aa00";
			input.dispatchEvent( new Event( "change", { bubbles: true } ) );
		` );
		await settle();
		assert.equal(
			await inner( "getComputedStyle( inner ).color" ),
			"rgb(0, 170, 0)",
			"a shadow variable is edited inside the closed root, from the element's Variables"
		);

		await styleTools.view( "Page" );
		await click( "label", "Outline every element" );
		assert.equal(
			await inner( "getComputedStyle( inner ).outlineStyle" ),
			"solid",
			"page-wide styles reach into the root"
		);

		assert.deepEqual(
			await page.evaluate(
				"[ document.querySelector( 'fancy-card' ).shadowRoot, window.cardRootModes[ 0 ] ]"
			),
			[ null, "closed" ],
			"the page still sees a closed root"
		);
		assert.equal(
			await inPanel( lastCardIsReallyOpen ),
			true,
			"StyleTools sees the same root open"
		);

		await click( "label", "Reach into closed shadow roots" );
		assert.deepEqual( await page.evaluate( createCard ), [ true, "closed" ] );
		assert.equal(
			await inPanel( lastCardIsReallyOpen ),
			false,
			"with the setting off, new roots are really closed"
		);
		await click( "label", "Reach into closed shadow roots" );
		assert.deepEqual(
			await page.evaluate( createCard ),
			[ true, "closed" ],
			"on again, the page still sees closed"
		);
		assert.equal( await inPanel( lastCardIsReallyOpen ), true );

		await styleTools.view( "Home" );
		await click( "[aria-label='This page'] button", "Reset" );
		await page.waitForTimeout( 500 );
		await styleTools.view( "Page" );
		assert.equal( await inner( "getComputedStyle( inner ).color" ), "rgb(170, 0, 255)" );
		assert.equal( await inner( "getComputedStyle( inner ).outlineStyle" ), "none" );
		assert.equal(
			await inner(
				"inner.hasAttribute( 'data-st-edit' ) || inner.style.getPropertyValue( '--card-accent' ) !== ''"
			),
			false,
			"Reset leaves no edit mark and no inline value on the shadow element"
		);
		assert.equal(
			await styleTools<boolean>(
				`return byText( "label", "Reach into closed shadow roots" ).querySelector( "input" ).checked;`
			),
			true,
			"Reset leaves the setting alone"
		);
	}
);
