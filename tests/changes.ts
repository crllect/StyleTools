import assert from "node:assert/strict";
import { eventually, runTest } from "./harness.ts";

type Row = {
	id: string;
	label: string;
	detail: string;
	top: number;
	height: number;
	textInset: number;
	buttonInset: number;
};

const green = "#00aa00";

await runTest(
	"changes",
	async ( { page, settle, openStyleTools } ) => {
		const styleTools = await openStyleTools();
		const send = async ( command: Record<string, unknown> ) => {
			await styleTools( `
				const port = chrome.runtime.connect( { name: "sidePanel" } );
				port.postMessage( { ...${
				JSON.stringify( command )
			}, tabId: chrome.devtools.inspectedWindow.tabId } );
				await new Promise( ( resolve ) => setTimeout( resolve, 100 ) );
				port.disconnect();
			` );
			await settle();
		};
		const rows = () =>
			styleTools<Row[]>( `
				const section = document.querySelector( "section[aria-label='Changes']" );
				if ( !section ) return [];
				const box = section.getBoundingClientRect();
				return [ ...section.querySelectorAll( ".changeRow" ) ].map( ( row ) => {
					const rect = row.getBoundingClientRect();
					const label = row.querySelector( ".changeLabel" );
					const range = document.createRange();
					range.selectNodeContents( label );
					return {
						id: row.dataset.change,
						label: label.textContent,
						detail: row.querySelector( ".changeDetail" ).textContent,
						top: rect.top,
						height: rect.height,
						textInset: range.getBoundingClientRect().left - box.left,
						buttonInset: box.right - row.querySelector( "button" ).getBoundingClientRect().right
					};
				} );
			` );
		const pageState = () =>
			page.evaluate<
				{ brand: string; space: string; forced: boolean; outline: string; rate: number }
			>(
				`( {
					brand: getComputedStyle( document.querySelector( ".cta" ) ).getPropertyValue( "--brand" ).trim(),
					space: getComputedStyle( document.documentElement ).getPropertyValue( "--space" ).trim(),
					forced: document.querySelector( ".cta" ).hasAttribute( "data-st-force" ),
					outline: getComputedStyle( document.getElementById( "box" ) ).outlineStyle,
					rate: document.getElementById( "pulse" ).getAnimations()[0]?.playbackRate ?? 1
				} )`
			);
		const pageScheme = () =>
			styleTools<string | null>( `
				const state = await chrome.runtime.sendMessage( {
					type: "toolState",
					tabId: chrome.devtools.inspectedWindow.tabId,
					tool: "Page"
				} );
				return state?.colorScheme ?? null;
			` );

		const cta = await page.locator( ".cta" ).boundingBox();
		if ( !cta ) throw new Error( "No .cta" );
		await page.mouse.click( cta.x + 5, cta.y + 5 );
		await settle();
		await send( { kind: "setVariable", scope: "element", name: "--brand", value: green } );
		await send( { kind: "setVariable", scope: "root", name: "--space", value: "20px" } );
		await send( { kind: "forceState", state: "hover" } );
		await send( {
			kind: "toolAction",
			view: { tool: "Page", action: { kind: "outlined", value: true } }
		} );
		await send( {
			kind: "toolAction",
			view: { tool: "Page", action: { kind: "colorScheme", value: "dark" } }
		} );
		await send( { kind: "motion", action: { kind: "rate", rate: 0.5 } } );
		await page.mouse.move( 1100, 700 );
		await settle();

		assert.deepEqual(
			await pageState(),
			{ brand: green, space: "20px", forced: true, outline: "solid", rate: 0.5 },
			"every change is on the page"
		);

		await styleTools.view( "Changes" );
		const listed = await eventually( rows, ( found ) => found.length === 6 );
		assert.deepEqual(
			listed.map( ( { label, detail } ) => [ label, detail ] ),
			[
				[ "--brand", "a.cta - #3366ff to #00aa00" ],
				[ "--space", ":root - 8px to 20px" ],
				[ "a.cta", "Forced hover" ],
				[ "Color scheme", "Dark" ],
				[ "Outlines", "Every element" ],
				[ "Motion speed", "0.5×" ]
			],
			"the Changes view lists every live change in source order"
		);
		for ( const row of listed ) {
			assert.equal( Math.round( row.height ), 32, `${row.label} is a 32px row` );
			assert.equal( Math.round( row.textInset ), 12, `${row.label} text sits 12px in` );
			assert.equal( Math.round( row.buttonInset ), 12, `${row.label} Revert sits 12px in` );
		}

		const [ first, second ] = listed;
		if ( !first || !second ) throw new Error( "Missing rows" );
		await styleTools( `
			document.querySelector( '.changeRow[data-change=${
			JSON.stringify( second.id )
		}] button' ).click();
		` );
		const afterOne = await eventually( rows, ( found ) => found.length === 5 );
		assert.equal(
			afterOne[0]?.top,
			first.top,
			"reverting the second row leaves the first in place"
		);
		assert.ok( !afterOne.some( ( { id } ) => id === second.id ), "only that row goes away" );
		assert.deepEqual(
			await eventually( pageState, ( state ) => state.space === "8px" ),
			{ brand: green, space: "8px", forced: true, outline: "solid", rate: 0.5 },
			"only the root variable edit is reverted"
		);

		const stateRow = afterOne.find( ( { label } ) => label === "a.cta" );
		await styleTools( `
			document.querySelector( '.changeRow[data-change=${
			JSON.stringify( stateRow?.id )
		}] button' ).click();
		` );
		assert.deepEqual(
			await eventually( pageState, ( state ) => !state.forced ),
			{ brand: green, space: "8px", forced: false, outline: "solid", rate: 0.5 },
			"reverting the forced state unpins only that state"
		);
		assert.equal( await pageScheme(), "dark", "the color scheme stays forced" );

		await styleTools( `
			byText( "section[aria-label='Changes'] .textButton", "Revert all" ).click();
			( await waitFor( () => byText( "section[aria-label='Changes'] .dangerButton", "Yes, revert all" ) ) ).click();
			await waitFor( () => byText( "section[aria-label='Changes'] p", "No changes" ), 3000 );
		` );
		assert.deepEqual(
			await eventually(
				pageState,
				( state ) => state.outline === "none" && state.rate === 1
			),
			{ brand: "#3366ff", space: "8px", forced: false, outline: "none", rate: 1 },
			"Revert all reverts every listed change"
		);
		assert.equal( await pageScheme(), null, "and the color scheme follows the system again" );
	},
	"page.html"
);
