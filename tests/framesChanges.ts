import assert from "node:assert/strict";
import { eventually, runTest } from "./harness.ts";

type Row = { id: string; label: string; detail: string; frame: string };

type FrameLook = { color: string; background: string };

const green = "rgb(0, 170, 85)";
const blue = "rgb(0, 0, 255)";
const resting = "rgb(68, 85, 102)";
const hovered = "rgb(170, 0, 0)";

await runTest(
	"framesChanges",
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
		const changesFrame = () => {
			const frame = page.frames().find( ( candidate ) =>
				candidate.url().includes( "changes-frame.html" )
			);
			if ( !frame ) throw new Error( "No changes frame" );
			return frame;
		};
		const frameLook = () =>
			changesFrame().evaluate<FrameLook>( `( {
				color: getComputedStyle( document.getElementById( "frame-button" ) ).color,
				background: getComputedStyle( document.getElementById( "frame-button" ) ).backgroundColor
			} )` );
		const rows = () =>
			styleTools<Row[]>( `
				const section = document.querySelector( "section[aria-label='Changes']" );
				if ( !section ) return [];
				return [ ...section.querySelectorAll( ".changeRow" ) ].map( ( row ) => ( {
					id: row.dataset.change,
					label: row.querySelector( ".changeLabel" ).textContent,
					detail: row.querySelector( ".changeDetail" ).textContent,
					frame: row.querySelector( ".changeFrame" )?.textContent ?? ""
				} ) );
			` );
		const revertRow = ( id: string ) =>
			styleTools( `
				document.querySelector( '.changeRow[data-change=${
				JSON.stringify( id )
			}] button' ).click();
			` );
		const selectFrameButton = async () => {
			await styleTools.view( "Inspect" );
			await page.mouse.move( 424, 84 );
			await settle();
			await page.mouse.click( 424, 84 );
			await settle();
			await eventually(
				() =>
					styleTools<string>(
						`return document.querySelector( ".selectionHeader .selector" )?.textContent ?? "";`
					),
				( text ) => /#frame-button/.test( text )
			);
		};
		const pinHover = async () => {
			await send( { kind: "forceState", state: "hover" } );
			await page.mouse.move( 1100, 700 );
			await settle();
		};

		await page.waitForTimeout( 1500 );
		await selectFrameButton();
		await send( {
			kind: "setVariable",
			scope: "element",
			name: "--frame-accent",
			value: "#0000ff"
		} );
		await pinHover();
		assert.deepEqual(
			await eventually(
				frameLook,
				( look ) => look.color === blue && look.background === hovered
			),
			{ color: blue, background: hovered },
			"the variable edit and the hover pin are on the frame's element"
		);

		await styleTools.view( "Changes" );
		const listed = await eventually( rows, ( found ) => found.length === 2 );
		assert.deepEqual(
			listed.map( ( { label, detail, frame } ) => [ label, detail, frame ] ),
			[
				[
					"--frame-accent",
					"button#frame-button - #00aa55 to #0000ff",
					" in iframe#changes-frame"
				],
				[ "button#frame-button", "Forced hover", " in iframe#changes-frame" ]
			],
			"the Changes view lists the frame's edit and pin with their frame"
		);
		assert.ok(
			listed.every( ( { id } ) => id.startsWith( "frame:" ) ),
			"frame rows have their own ids"
		);

		const [ variableRow, stateRow ] = listed;
		if ( !variableRow || !stateRow ) throw new Error( "Missing rows" );
		await revertRow( stateRow.id );
		assert.deepEqual(
			await eventually( frameLook, ( look ) => look.background === resting ),
			{ color: blue, background: resting },
			"reverting the pin unforces hover and keeps the variable edit"
		);
		assert.deepEqual(
			( await eventually( rows, ( found ) => found.length === 1 ) ).map( ( { id } ) => id ),
			[ variableRow.id ],
			"only the pin row goes away"
		);

		await revertRow( variableRow.id );
		assert.deepEqual(
			await eventually( frameLook, ( look ) => look.color === green ),
			{ color: green, background: resting },
			"reverting the variable restores the frame's value"
		);
		await styleTools( `
			await waitFor( () => byText( "section[aria-label='Changes'] p", "No changes" ), 3000 );
		` );

		await selectFrameButton();
		await send( {
			kind: "setVariable",
			scope: "element",
			name: "--frame-accent",
			value: "#0000ff"
		} );
		await pinHover();
		await eventually(
			frameLook,
			( look ) => look.color === blue && look.background === hovered
		);
		await styleTools.view( "Changes" );
		await eventually( rows, ( found ) => found.length === 2 );
		await styleTools( `
			byText( "section[aria-label='Changes'] .textButton", "Revert all" ).click();
			( await waitFor( () => byText( "section[aria-label='Changes'] .dangerButton", "Yes, revert all" ) ) ).click();
			await waitFor( () => byText( "section[aria-label='Changes'] p", "No changes" ), 3000 );
		` );
		assert.deepEqual(
			await eventually(
				frameLook,
				( look ) => look.color === green && look.background === resting
			),
			{ color: green, background: resting },
			"Revert all clears the frame's edit and pin"
		);
	},
	"changes-frames.html",
	120_000
);
