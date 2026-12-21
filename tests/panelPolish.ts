import assert from "node:assert/strict";
import { eventually, runTest } from "./harness.ts";

const rowScript = ( pattern: RegExp ) =>
	`[ ...document.querySelectorAll( "[aria-label='Tree'] .treeItem" ) ].find( ( row ) => ${pattern}.test( ( row.querySelector( ".treeName" ) ?? row ).textContent ) )`;

await runTest( "panelPolish", async ( { page, settle, inPanel, openStyleTools } ) => {
	const styleTools = await openStyleTools();

	await styleTools.view( "Inspect" );
	await styleTools(
		`chrome.devtools.inspectedWindow.eval( ${
			JSON.stringify( "inspect( document.querySelector( '#middle' ) )" )
		} );`
	);
	await openStyleTools();
	await styleTools(
		`await waitFor( () => document.querySelector( "[aria-label='Tree'] .treeItem[aria-current='true']" )?.textContent.includes( "#middle" ), 5000 );`
	);
	const rowState = ( pattern: RegExp ) =>
		styleTools<{ current: boolean; expanded: string | null }>( `
			const row = ${rowScript( pattern )};
			return { current: row.getAttribute( "aria-current" ) === "true", expanded: row.getAttribute( "aria-expanded" ) };
		` );
	await styleTools(
		`${rowScript( /^p\.two/ )}.querySelector( ".treeName" ).click(); return true;`
	);
	const clicked = await eventually(
		() => rowState( /^p\.two/ ),
		( state ) => state.current && state.expanded === "true"
	);
	assert.deepEqual(
		clicked,
		{ current: true, expanded: "true" },
		"clicking a row's name selects it and opens it"
	);
	await styleTools(
		`${rowScript( /^p\.two/ )}.querySelector( ".treeName" ).click(); return true;`
	);
	assert.equal(
		( await eventually( () => rowState( /^p\.two/ ), ( state ) => state.expanded === "false" ) )
			.expanded,
		"false",
		"clicking the selected row's name closes it"
	);
	assert.equal(
		await styleTools<string>(
			`return getComputedStyle( ${rowScript( /^p\.two/ )} ).userSelect;`
		),
		"none",
		"clicking a row doesn't highlight its text"
	);

	await styleTools( `
		const select = document.querySelector( "[aria-label='Tools'] button[aria-label='Select']" );
		if ( select.getAttribute( "aria-pressed" ) !== "true" ) select.click();
		return true;
	` );
	await settle();
	const shieldHidden = () =>
		inPanel<boolean>( `return panel.querySelector( ".shield" ).hidden;` );
	assert.equal( await shieldHidden(), false, "Select shows the shield" );
	const pressInPanel = ( type: "keydown" | "keyup" ) =>
		styleTools(
			`window.dispatchEvent( new KeyboardEvent( "${type}", { key: "z", code: "KeyZ", keyCode: 90, bubbles: true } ) ); return true;`
		);
	await pressInPanel( "keydown" );
	assert.equal(
		await eventually( shieldHidden, Boolean ),
		true,
		"holding Z in the panel lets the pointer through to the page"
	);
	await page.waitForTimeout( 400 );
	assert.equal( await shieldHidden(), true, "and the page's focus doesn't cancel it" );
	await pressInPanel( "keyup" );
	assert.equal(
		await eventually( shieldHidden, ( hidden ) => !hidden ),
		false,
		"letting go of Z brings the shield back"
	);

	const focusAfterHotkey = await styleTools<string>( `
		const button = document.querySelector( "[aria-label='Tools'] button[aria-label='Measure']" );
		button.dispatchEvent( new PointerEvent( "pointerdown", { bubbles: true } ) );
		button.focus();
		window.dispatchEvent( new KeyboardEvent( "keydown", { key: "t", code: "KeyT", keyCode: 84, bubbles: true } ) );
		await new Promise( ( resolve ) => setTimeout( resolve, 100 ) );
		window.dispatchEvent( new KeyboardEvent( "keydown", { key: "t", code: "KeyT", keyCode: 84, bubbles: true } ) );
		return document.activeElement === document.body ? "body" : document.activeElement?.getAttribute( "aria-label" ) ?? "";
	` );
	assert.equal(
		focusAfterHotkey,
		"body",
		"a hotkey doesn't light up the button the mouse last focused"
	);

	await styleTools.view( "Colors" );
	await styleTools( `
		const format = await waitFor( () => byText( "[aria-label='Picker'] button", "hsl" ) );
		format.click();
		return true;
	` );
	const field = ( format: string ) =>
		`document.querySelector( "[aria-label='Convert'] input[aria-label='Color as ${format}']" )`;
	const type = ( format: string, text: string ) =>
		styleTools( `
			const input = await waitFor( () => ${field( format )} );
			input.value = ${JSON.stringify( text )};
			input.dispatchEvent( new Event( "input", { bubbles: true } ) );
			return true;
		` );
	const valueOf = ( format: string ) =>
		styleTools<string>( `return ${field( format )}?.value ?? "";` );
	assert.equal(
		await eventually(
			() =>
				styleTools<string>(
					`return document.querySelector( "[aria-label='Convert'] .controlLabel" )?.textContent.trim() ?? "";`
				),
			( label ) => label === "hsl"
		),
		"hsl",
		"the preferred format is the first row"
	);
	await type( "hsl", "hsl(0 100% 50%)" );
	assert.equal(
		await eventually( () => valueOf( "hex" ), ( value ) => value === "#ff0000" ),
		"#ff0000",
		"typing in the hsl row fills the hex row"
	);
	await type( "hex", "#00ff00" );
	assert.match(
		await eventually( () => valueOf( "rgb" ), ( value ) => /0,? 255,? 0/.test( value ) ),
		/0,? 255,? 0/,
		"typing in the hex row fills the rgb row"
	);
	assert.equal( await valueOf( "hex" ), "#00ff00", "the row being typed in keeps its text" );
}, "tree.html" );
