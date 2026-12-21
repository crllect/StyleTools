import assert from "node:assert/strict";
import { eventually, runTest } from "./harness.ts";

await runTest(
	"figmaUser",
	async ( { page, settle, openStyleTools, inPanel } ) => {
		const inStyleTools = await openStyleTools();
		const railState = ( label: string ) =>
			inStyleTools<string | null>(
				`return document.querySelector( "[aria-label='Tools'] button[aria-label='${label}']" )?.getAttribute( "aria-pressed" ) ?? null;`
			);
		const pressed = ( label: string, expected: string ) =>
			eventually( () => railState( label ), ( state ) => state === expected );
		const press = async ( key: string ) => {
			await page.keyboard.press( key );
			await settle();
		};

		assert.equal( await page.locator( "style-tools" ).count(), 1 );
		assert.equal( await pressed( "Select", "true" ), "true", "Select is the starting tool" );
		await press( "m" );
		assert.equal( await pressed( "Measure", "true" ), "true", "M switches to Measure" );
		await press( "v" );
		assert.equal( await pressed( "Select", "true" ), "true", "V switches back to Select" );

		await inStyleTools(
			`( await waitFor( () => byText( "label", "Link rail tools and tabs" ) ) ).querySelector( "input" ).click();`
		);
		const sidePanelText = () =>
			inStyleTools<string>( `return document.body.innerText.replace( /\\s+/g, " " );` );
		const waitForSidePanel = ( pattern: RegExp ) =>
			inStyleTools<string>( `
				await waitFor( () => ${pattern}.test( document.body.innerText.replace( /\\s+/g, " " ) ) );
				return document.body.innerText.replace( /\\s+/g, " " );
			` );

		await page.mouse.move( 460, 84 );
		await settle();
		await page.mouse.click( 460, 84 );
		const selected = await waitForSidePanel( /iframe#cross .*Cross/ );
		assert.match(
			selected,
			/iframe#cross .*Cross/,
			"the frame path leads the selection"
		);
		assert.match( selected, /Box Width 120px Height 40px/, "the size reads as CSS" );
		assert.match( selected, /Padding 1px, 6px/, "padding" );
		assert.match( selected, /Background Color #EFEFEF/, "background" );
		assert.match(
			selected,
			/Text Font family Arial Font weight 400 Font size 13\.33/,
			"text style"
		);
		assert.match(
			selected,
			/Code Copy CSS .*width: 120px; height: 40px; padding: 1px 6px;/,
			"the CSS uses the same values"
		);

		await inStyleTools(
			`( await waitFor( () => [ ...document.querySelectorAll( "[aria-label='Tree'] .treeItem .treeName" ) ].filter( ( name ) => name.textContent === "body" )[1] ) ).click();`
		);
		const parent = await waitForSidePanel( /Cross-origin frame/ );
		assert.match(
			parent,
			/Cross-origin frame/,
			"clicking an ancestor in the tree selects it inside the frame"
		);

		await press( "t" );
		assert.equal(
			await pressed( "Motion settings", "true" ),
			"true",
			"T applies the motion settings"
		);
		assert.match(
			await waitForSidePanel( /Scrub all/ ),
			/Playback/,
			"Motion settings open the Motion view"
		);
		await press( " " );
		assert.equal( await pressed( "Pause", "true" ), "true", "Space pauses everything" );
		assert.match(
			await inPanel<string>( `return panel.querySelector( ".toast" ).textContent;` ),
			/Paused/
		);
		await press( " " );
		await press( "t" );
		assert.equal( await pressed( "Motion settings", "false" ), "false" );
		await inStyleTools.view( "Inspect" );

		const emptySpot = await page.evaluate<{ x: number; y: number } | null>( `( () => {
			for ( let y = 790; y > 0; y -= 30 ) {
				for ( let x = 1190; x > 0; x -= 30 ) {
					const found = document.elementsFromPoint( x, y ).find( ( element ) => element.localName !== "style-tools" );
					if ( found === document.documentElement || found === document.body ) return { x, y };
				}
			}
			return null;
		} )()` );
		if ( !emptySpot ) throw new Error( "The fixture has no empty spot" );
		await page.mouse.click( emptySpot.x, emptySpot.y );
		await settle();
		assert.match(
			await waitForSidePanel( /Nothing selected/ ),
			/Nothing selected/,
			"clicking the empty page deselects"
		);
		await inStyleTools(
			`document.querySelector( "[aria-label='Tools'] button[aria-label='Select']" ).click();`
		);
		assert.equal( await pressed( "Select", "false" ), "false", "the rail turns the tool off" );
		assert.equal(
			await pressed( "Measure", "false" ),
			"false",
			"tools take turns with the mouse"
		);
		assert.match(
			await sidePanelText(),
			/This page Reload/,
			"unselecting the tool returns to Home"
		);
		const crossFrame = page.frames().find( ( frame ) =>
			frame.url().includes( "frame-cross.html" )
		);
		await crossFrame?.evaluate(
			`window.clicks = 0; document.addEventListener( "click", () => window.clicks++ );`
		);
		await page.mouse.click( 460, 84 );
		await settle();
		assert.equal(
			await crossFrame?.evaluate( `window.clicks` ),
			1,
			"with no tool, clicks reach the page"
		);
		await inStyleTools.view( "Inspect" );
		assert.match(
			await sidePanelText(),
			/Nothing selected/,
			"nothing is selected"
		);

		await page.mouse.click( 900, 600 );
		await settle();
		await page.evaluate( `( () => {
			window.escapes = [];
			window.addEventListener( "keydown", ( event ) => {
				if ( event.key === "Escape" ) window.escapes.push( event.defaultPrevented );
			} );
		} )()` );
		await press( "Escape" );
		assert.equal(
			await inPanel<boolean>( `return document.querySelector( "style-tools" ) !== null;` ),
			true,
			"Esc isn't a StyleTools key, so StyleTools stays on"
		);
		assert.deepEqual(
			await page.evaluate<boolean[]>( "window.escapes" ),
			[ false ],
			"and reaches the page untouched"
		);
		assert.equal(
			await inStyleTools<boolean>(
				`return document.querySelectorAll( "[aria-label='Tools'] .railButton:not(.railLibrary)" ).length === 7;`
			),
			true,
			"and DevTools keeps every tool in its rail"
		);
	},
	"frames.html",
	90_000
);
