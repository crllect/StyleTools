import assert from "node:assert/strict";
import { eventually, runTest } from "./harness.ts";

await runTest( "pause", async ( { page, settle, inPanel, openStyleTools, closeDevtools } ) => {
	const inStyleTools = await openStyleTools();
	const pressed = ( label: string, expected: string ) =>
		eventually(
			() =>
				inStyleTools<string | null>(
					`return document.querySelector( "[aria-label='Tools'] button[aria-label='${label}']" )?.getAttribute( "aria-pressed" ) ?? null;`
				),
			( value ) => value === expected
		);
	const read = ( expression: string ) => page.evaluate<string>( expression );
	const count = async ( id: string ) =>
		Number( await read( `document.getElementById( "${id}" ).textContent` ) );
	const frameTicks = async () => {
		const frame = page.frames().find( ( candidate ) =>
			candidate.url().includes( "pause-frame" )
		);
		if ( !frame ) throw new Error( "The pause frame is missing" );
		return Number(
			await frame.evaluate<string>( `document.getElementById( "ticks" ).textContent` )
		);
	};
	const centerOf = async ( selector: string ) => {
		const box = await page.locator( selector ).first().boundingBox();
		if ( !box ) throw new Error( `${selector} has no box` );
		return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
	};
	const hoverWithZ = async ( selector: string ) => {
		await page.keyboard.down( "z" );
		const { x, y } = await centerOf( selector );
		await page.mouse.move( x, y, { steps: 4 } );
		await settle();
	};
	const pressP = async () => {
		await page.keyboard.press( "p" );
		await settle();
	};
	const isStill = async () => {
		const before = [ await count( "ticks" ), await count( "frames" ), await frameTicks() ];
		await page.waitForTimeout( 400 );
		const after = [ await count( "ticks" ), await count( "frames" ), await frameTicks() ];
		return before.map( ( value, index ) => after[index] === value );
	};
	const submenuDisplay = ( menu: string ) =>
		read( `getComputedStyle( document.querySelector( "${menu} .submenu" ) ).display` );

	await hoverWithZ( "#js-menu" );
	assert.equal( await read( `document.getElementById( "js-menu" ).className` ), "menu open" );
	await pressP();
	await page.keyboard.up( "z" );
	assert.equal( await pressed( "Pause", "true" ), "true", "P presses the Pause button" );
	await page.mouse.move( 300, 500, { steps: 4 } );
	await settle();
	assert.deepEqual(
		await isStill(),
		[ true, true, true ],
		"timers, animation frames and the frame's timers are held"
	);
	assert.equal(
		await read( `document.getElementById( "js-menu" ).className` ),
		"menu open",
		"a menu that closes on mouseleave stays open"
	);
	const clicksBefore = await read( `document.body.dataset.clicks ?? "0"` );
	await page.keyboard.down( "z" );
	await page.mouse.click( 300, 500 );
	await page.keyboard.up( "z" );
	await settle();
	assert.equal(
		await read( `document.body.dataset.clicks ?? "0"` ),
		clicksBefore,
		"the page sees no clicks"
	);

	await pressP();
	assert.equal( await pressed( "Pause", "false" ), "false" );
	assert.deepEqual( await isStill(), [ false, false, false ], "everything runs again" );

	await hoverWithZ( "#css-menu" );
	assert.equal( await submenuDisplay( "#css-menu" ), "block" );
	await pressP();
	await page.keyboard.up( "z" );
	await page.mouse.move( 300, 500, { steps: 4 } );
	await settle();
	assert.equal(
		await submenuDisplay( "#css-menu" ),
		"block",
		"a CSS :hover menu stays open after the pointer leaves"
	);
	await pressP();
	assert.equal( await submenuDisplay( "#css-menu" ), "none", "and closes on resume" );

	const button = await centerOf( "#button" );
	await page.mouse.click( button.x, button.y );
	await settle();
	const clickState = async ( label: string ) => {
		await inStyleTools(
			`( await waitFor( () => byText( "[aria-label='States'] button", ${
				JSON.stringify( label )
			} ) ) ).click();
			await waitFor( () => byText( "[aria-label='States'] button[aria-checked='true']", ${
				JSON.stringify( label )
			} ) );`
		);
		await settle();
	};
	const buttonStyle = ( property: string ) =>
		read(
			`getComputedStyle( document.getElementById( "button" ) )[${JSON.stringify( property )}]`
		);

	await inStyleTools(
		`await waitFor( () => /Get started/.test( document.body?.innerText ?? "" ) );`
	);
	assert.equal( await buttonStyle( "backgroundColor" ), "rgb(37, 99, 235)" );
	await clickState( "Hover" );
	assert.equal( await buttonStyle( "backgroundColor" ), "rgb(29, 78, 216)", "Hover shows live" );
	assert.match(
		await inStyleTools<string>( `return document.body.innerText;` ),
		/#1D4ED8/,
		"the properties follow the forced state"
	);
	await clickState( "Focus" );
	assert.equal( await buttonStyle( "outlineStyle" ), "solid", "Focus shows the focus ring" );
	await clickState( "Pressed" );
	assert.equal(
		await buttonStyle( "backgroundColor" ),
		"rgb(30, 58, 138)",
		"Pressed shows live"
	);
	await clickState( "Disabled" );
	assert.equal( await buttonStyle( "opacity" ), "0.5", "Disabled shows live" );
	await clickState( "Default" );
	assert.equal( await buttonStyle( "backgroundColor" ), "rgb(37, 99, 235)" );
	assert.equal( await read( `String( document.getElementById( "button" ).disabled )` ), "false" );
	assert.equal(
		await read( `String( document.querySelectorAll( "[data-st-force]" ).length )` ),
		"0",
		"Default leaves nothing on the page"
	);

	await inStyleTools(
		`( await waitFor( () => document.querySelector( "[aria-label='Tools'] button[aria-label='Pause']" ) ) ).click();`
	);
	await inStyleTools(
		`await waitFor( () => document.querySelector( "[aria-label='Tools'] button[aria-label='Pause']" ).getAttribute( "aria-pressed" ) === "true" );`
	);
	await settle();
	assert.deepEqual( await isStill(), [ true, true, true ], "the rail pauses the page" );
	await inStyleTools(
		`document.querySelector( "[aria-label='Tools'] button[aria-label='Pause']" ).click();`
	);
	await inStyleTools(
		`await waitFor( () => document.querySelector( "[aria-label='Tools'] button[aria-label='Pause']" ).getAttribute( "aria-pressed" ) === "false" );`
	);
	await settle();
	assert.deepEqual( await isStill(), [ false, false, false ], "and resumes it" );

	const shieldShown = () =>
		inPanel<boolean>( `return !panel.querySelector( ".shield" ).hidden;` );
	const pageHasFocus = () => page.evaluate<boolean>( "document.hasFocus()" );
	const releaseZOutsideWindow = async ( message: string ) => {
		await page.keyboard.down( "z" );
		await settle();
		assert.equal( await shieldShown(), false, "Z lets the pointer through while paused" );
		const other = await page.context().newPage();
		await other.bringToFront();
		assert.equal(
			await eventually( pageHasFocus, ( focused ) => !focused ),
			false,
			"the page lost focus"
		);
		const lostAt = Date.now();
		assert.equal( await eventually( shieldShown, ( shown ) => shown, 1000 ), true, message );
		assert.ok( Date.now() - lostAt < 500, `${message} at once (${Date.now() - lostAt}ms)` );
		await other.close();
		await page.bringToFront();
		await page.keyboard.up( "z" );
		await settle();
	};
	const focusSession = await page.context().newCDPSession( page );
	await focusSession.send( "Emulation.setFocusEmulationEnabled", { enabled: false } );
	await page.bringToFront();
	await pressP();
	assert.equal( await pressed( "Pause", "true" ), "true" );
	await releaseZOutsideWindow( "letting go of Z outside the window brings the shield back" );
	await page.evaluate( `document.querySelector( "iframe" ).contentWindow.focus()` );
	await settle();
	await releaseZOutsideWindow( "also when the frame had focus" );
	await pressP();
	assert.equal( await pressed( "Pause", "false" ), "false" );

	type Counts = Record<string, number>;
	const sourceCounts = () => page.evaluate<Counts>( "( { ...window.sourceCounts } )" );
	const sourceProblems = () => page.evaluate<Counts>( "( { ...window.sourceProblems } )" );
	const allMoved = ( from: Counts, to: Counts ) =>
		Object.keys( from ).filter( ( name ) => ( to[name] ?? 0 ) <= ( from[name] ?? 0 ) );
	const announcements = () => page.evaluate<number>( "new Set( window.announcements ).size" );

	assert.equal(
		await page.evaluate<boolean>( "window.subclassKeepsPrototype()" ),
		true,
		"a subclass of a hooked observer keeps its prototype"
	);
	const idle = await sourceCounts();
	await page.evaluate( "window.startSources()" );
	assert.deepEqual(
		allMoved(
			idle,
			await eventually( sourceCounts, ( counts ) => allMoved( idle, counts ).length === 0 )
		),
		[],
		"every source runs"
	);
	await pressP();
	assert.equal( await pressed( "Pause", "true" ), "true" );
	const held = await sourceCounts();
	await page.evaluate( "window.touchObserved()" );
	await page.waitForTimeout( 600 );
	assert.deepEqual(
		await sourceCounts(),
		held,
		"Pause holds message channels, window messages, idle callbacks, fetch, XHR, workers, broadcast channels and observers"
	);
	const framesBefore = await announcements();
	await page.evaluate( "window.addJoiningFrame()" );
	assert.equal(
		await eventually( announcements, ( count ) => count > framesBefore ),
		framesBefore + 1,
		"a new frame still joins while paused"
	);
	await pressP();
	assert.equal( await pressed( "Pause", "false" ), "false" );
	await page.waitForTimeout( 600 );
	assert.deepEqual( allMoved( held, await sourceCounts() ), [], "every source runs again" );
	await page.evaluate( "window.stopSources()" );
	assert.deepEqual(
		await sourceProblems(),
		{ xhrDoneTwice: 0, workerGaps: 0 },
		"XHR finishes once per request and no worker message is lost"
	);

	await clickState( "Hover" );
	await closeDevtools();
	assert.equal(
		await eventually( () => page.locator( "style-tools" ).count(), ( count ) => count === 0 ),
		0,
		"closing DevTools hides StyleTools"
	);
	assert.equal(
		await read( `String( document.querySelectorAll( "[data-st-force]" ).length )` ),
		"0",
		"hiding StyleTools clears forced states"
	);
	await page.mouse.move( 300, 500 );
	await settle();
	assert.equal( await buttonStyle( "backgroundColor" ), "rgb(37, 99, 235)" );
}, "pause.html" );
