import assert from "node:assert/strict";
import { eventually, runTest } from "./harness.ts";

type Row = { name: string; text: string; uses: string };

const green = "rgb(0, 170, 85)";
const blue = "rgb(0, 0, 255)";

await runTest(
	"frameTokens",
	async ( { page, settle, openStyleTools, inTarget, extensionOrigin } ) => {
		const styleTools = await openStyleTools();
		const click = async ( selector: string, label: string ) => {
			await styleTools(
				`( await waitFor( () => byText( ${JSON.stringify( selector )}, ${
					JSON.stringify( label )
				} ) ) ).click();`
			);
			await settle();
		};
		const tokensFrame = () => {
			const frame = page.frames().find( ( candidate ) =>
				candidate.url().includes( "frame-tokens.html" )
			);
			if ( !frame ) throw new Error( "No tokens frame" );
			return frame;
		};
		const frameButtonColor = () =>
			tokensFrame().evaluate<string>(
				"getComputedStyle( document.getElementById( 'frame-button' ) ).color"
			);
		const rows = () =>
			styleTools<Row[]>( `
			return [ ...document.querySelectorAll( ".tokenRow:not(.suggestionRow)" ) ].map( ( row ) => ( {
				name: row.title,
				text: row.innerText.replace( /\\s+/g, " " ),
				uses: row.querySelector( ".countButton" )?.textContent.trim() ?? ""
			} ) );
		` );
		const selector = () =>
			styleTools<string>(
				`return document.querySelector( ".selectionHeader .selector" )?.textContent ?? "";`
			);
		const selectFrameButton = async () => {
			await styleTools.view( "Inspect" );
			await page.mouse.move( 424, 84 );
			await settle();
			await page.mouse.click( 424, 84 );
			await settle();
			return eventually( selector, ( text ) => /#frame-button/.test( text ) );
		};
		const editFrameAccent = async ( value: string ) => {
			await styleTools( `
			const input = await waitFor( () => document.querySelector( '[aria-label=Variables] input[aria-label="--frame-accent"]' ), 5000 );
			input.value = ${JSON.stringify( value )};
			input.dispatchEvent( new Event( "change", { bubbles: true } ) );
		` );
			await settle();
		};

		await page.waitForTimeout( 1500 );
		await styleTools.view( "Tokens" );
		await click( "button", "Rescan" );
		const scanned = await eventually(
			rows,
			( found ) => found.some( ( row ) => row.name === "--frame-accent" )
		);
		assert
			.ok(
				scanned.some( ( row ) => row.name === "--top-accent" ),
				"the Tokens view lists the top page's tokens"
			);
		assert.ok(
			scanned.some( ( row ) => row.name === "--frame-accent" ),
			"and the cross-origin frame's tokens in the same list"
		);
		const shared = scanned.filter( ( row ) => row.name === "--shared-space" );
		assert.equal( shared.length, 1, "a token with one value in both documents is one row" );
		assert.equal( shared[0]?.uses, "2 uses", "its uses add up" );
		const brand = scanned.filter( ( row ) => row.name === "--brand" );
		assert.equal(
			brand.length,
			2,
			"a token with a different value per document gets a row per value"
		);
		assert.ok(
			brand.some( ( row ) => /iframe#tokens-frame/.test( row.text ) ),
			"the frame's value is labeled with its frame"
		);

		assert.match( await selectFrameButton(), /#frame-button/ );
		assert.match(
			await eventually(
				() =>
					styleTools<string>(
						`return [ ...document.querySelectorAll( ".tokenChip" ) ].map( ( chip ) => chip.textContent ).join( " " );`
					),
				( chips ) => /frame-accent/.test( chips )
			),
			/frame-accent/,
			"token chips show for an element inside the frame"
		);
		assert.match(
			await eventually(
				() =>
					styleTools<string>(
						`return document.querySelector( "[aria-label=Variables]" )?.textContent ?? "";`
					),
				( text ) => text.includes( "--frame-accent" )
			),
			/--frame-accent/,
			"variables are listed for an element inside the frame"
		);

		await editFrameAccent( "#0000ff" );
		assert.equal(
			await eventually( frameButtonColor, ( color ) => color === blue ),
			blue,
			"editing a variable changes the element inside the frame"
		);
		await styleTools.view( "Home" );
		await styleTools( `byText( "[aria-label='This page'] button", "Reset" ).click();` );
		await settle();
		assert.equal(
			await eventually( frameButtonColor, ( color ) => color === green ),
			green,
			"Reset undoes the edit inside the frame"
		);

		await click( "label", "Keep on reload" );
		await selectFrameButton();
		await editFrameAccent( "#0000ff" );
		await eventually( frameButtonColor, ( color ) => color === blue );
		await page.waitForTimeout( 1300 );
		await page.reload();
		await page.waitForTimeout( 2500 );
		assert.equal(
			await eventually( frameButtonColor, ( color ) => color === blue ),
			blue,
			"with Keep on reload the frame's edit comes back after a reload"
		);
		await styleTools.view( "Home" );
		await click( "label", "Keep on reload" );
		await styleTools( `byText( "[aria-label='This page'] button", "Reset" ).click();` );
		await settle();

		const inDevtools = await inTarget( ( target ) =>
			target.type === "page" && target.url.startsWith( "devtools://" )
		);
		await styleTools(
			`chrome.devtools.inspectedWindow.eval( "inspect( document.getElementById( 'frame-button' ) )", { frameURL: ${
				JSON.stringify( tokensFrame().url() )
			} } );`
		);
		await inDevtools( `
		const legacy = await import( "./ui/legacy/legacy.js" );
		await legacy.InspectorView.InspectorView.instance().showPanel( "elements" );
		const elements = await import( "./panels/elements/elements.js" );
		const pane = elements.ElementsPanel.ElementsPanel.instance().sidebarPaneView.tabbedPane();
		pane.selectTab( pane.tabs.find( ( tab ) => tab.id === "style-tools" ).id );
	` );
		const inSidebar = await inTarget( ( target ) =>
			target.url === `${extensionOrigin}/pages/devtools/sidebar.html`
		);
		const sidebarSelection = () =>
			inSidebar<string>( `
			await waitFor( () => document.querySelector( ".tokenChip" ), 8000 );
			return document.querySelector( ".selectionHeader .selector" )?.textContent + " " + [ ...document.querySelectorAll( ".tokenChip" ) ].map( ( chip ) => chip.textContent ).join( " " );
		` );
		assert.match(
			await sidebarSelection(),
			/#frame-button .*frame-accent/,
			"the Elements pane opens on a node picked inside a frame, with its token chips"
		);
		await styleTools(
			`chrome.devtools.inspectedWindow.eval( "inspect( document.getElementById( 'top-button' ) )" );`
		);
		assert.match(
			await eventually( sidebarSelection, ( text ) => /#top-button/.test( text ) ),
			/#top-button .*(top-accent|brand)/,
			"the Elements pane shows token chips for a top-page node"
		);
	},
	"frames-tokens.html",
	150_000
);
