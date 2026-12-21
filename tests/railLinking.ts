import assert from "node:assert/strict";
import { eventually, runTest } from "./harness.ts";

const toolNames = [ "Select", "Measure", "Capture", "Pick color", "Motion settings" ] as const;

await runTest( "railLinking", async ( { openStyleTools } ) => {
	const styleTools = await openStyleTools();
	const pressed = () =>
		styleTools<string[]>( `
			return ${JSON.stringify( toolNames )}.filter( ( label ) =>
				document.querySelector( "[aria-label='Tools'] button[aria-label='" + label + "']" )?.getAttribute( "aria-pressed" ) === "true"
			);
		` );
	const activeView = () =>
		styleTools<string>(
			`return document.querySelector( ".viewTab[aria-selected='true'], .viewTab[aria-current='page'], .viewTab.isActive" )?.textContent.trim() ?? "";`
		);
	const rail = ( label: string ) =>
		styleTools(
			`document.querySelector( "[aria-label='Tools'] button[aria-label='${label}']" ).click(); return true;`
		);
	const expectPressed = async ( expected: string[], message: string ) =>
		assert.deepEqual(
			await eventually( pressed, ( value ) =>
				JSON.stringify( value ) === JSON.stringify( expected ) ),
			expected,
			message
		);
	const setLinked = async ( linked: boolean ) => {
		await styleTools.view( "Home" );
		await styleTools( `
			const label = [ ...document.querySelectorAll( "label.check" ) ].find( ( item ) => /Link rail tools/.test( item.textContent ) );
			const input = label.querySelector( "input" );
			if ( input.checked !== ${linked} ) input.click();
			return true;
		` );
	};

	await setLinked( true );
	await rail( "Select" );
	await expectPressed( [ "Select" ], "the rail turns Select on" );
	await rail( "Motion settings" );
	await expectPressed( [ "Motion settings" ], "linked: Motion on the rail turns Select off" );
	assert.equal( await eventually( activeView, ( view ) => view === "Motion" ), "Motion" );
	await rail( "Motion settings" );
	await expectPressed( [], "linked: picking Motion settings again turns it off" );
	assert.equal(
		await eventually( activeView, ( view ) => view === "Home" ),
		"Home",
		"linked: unselecting Motion settings returns to Home"
	);
	await rail( "Select" );
	await expectPressed( [ "Select" ], "linked: Select on the rail turns Motion off" );
	assert.equal( await eventually( activeView, ( view ) => view === "Inspect" ), "Inspect" );
	await rail( "Select" );
	await expectPressed( [], "linked: picking the active tool again turns it off" );
	assert.equal(
		await eventually( activeView, ( view ) => view === "Home" ),
		"Home",
		"linked: unselecting a tool returns to Home"
	);
	await rail( "Measure" );
	assert.equal( await eventually( activeView, ( view ) => view === "Measure" ), "Measure" );
	await rail( "Measure" );
	await expectPressed( [], "linked: picking Measure again turns it off" );
	assert.equal(
		await eventually( activeView, ( view ) => view === "Home" ),
		"Home",
		"linked: unselecting Measure returns to Home"
	);
	await rail( "Select" );
	await expectPressed( [ "Select" ], "linked: Select turns back on" );
	assert.equal( await eventually( activeView, ( view ) => view === "Inspect" ), "Inspect" );
	await styleTools.view( "Motion" );
	await expectPressed(
		[ "Motion settings" ],
		"linked: the Motion tab turns Motion on and Select off"
	);
	await styleTools.view( "Measure" );
	await expectPressed( [ "Measure" ], "linked: the Measure tab turns Motion off" );
	await rail( "Motion settings" );
	await expectPressed( [ "Motion settings" ], "linked: Motion on the rail turns Measure off" );

	await setLinked( false );
	await expectPressed( [], "linked: Home turns every paired tool off" );
	await rail( "Select" );
	await rail( "Motion settings" );
	await expectPressed(
		[ "Select", "Motion settings" ],
		"unlinked: Motion doesn't turn Select off"
	);
	await styleTools.view( "Measure" );
	await expectPressed( [ "Select", "Motion settings" ], "unlinked: a tab changes no tool" );
	await rail( "Measure" );
	await expectPressed(
		[ "Measure", "Motion settings" ],
		"unlinked: a pointer tool doesn't turn Motion off"
	);
} );
