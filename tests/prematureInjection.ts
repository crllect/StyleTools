import assert from "node:assert/strict";
import type { Frame, Page } from "playwright";
import { eventually, openTestSession } from "./harness.ts";

const session = await openTestSession( "frames.html" );
const timeout = setTimeout( () => {
	console.error( "timeout prematureInjection" );
	void session.close().finally( () => process.exit( 1 ) );
}, 90_000 );

try {
	const {
		page,
		worker,
		settle,
		inPopup,
		openStyleTools,
		openPanel,
		closeDevtools,
		fixtureOrigin
	} = session;
	const crossButton = /iframe#cross .*#cross-button/;

	const frameAt = ( target: Page, url: string ) => {
		const frame = target.frames().find( ( candidate ) => candidate.url().includes( url ) );
		if ( !frame ) throw new Error( `No frame at ${url}` );
		return frame;
	};
	const framesOf = ( target: Page ) => {
		const cross = frameAt( target, "127.0.0.1" );
		const nested = cross.childFrames()[0];
		if ( !nested ) throw new Error( "No nested frame" );
		return [ target.mainFrame(), frameAt( target, "frame-inner" ), cross, nested ];
	};
	const hooksIn = ( frame: Frame ) =>
		frame.evaluate<string[]>(
			"Object.getOwnPropertySymbols( window ).map( ( symbol ) => symbol.description ?? '' ).filter( ( name ) => name.startsWith( 'styleTools.' ) )"
		);
	const hookedFrames = async ( target: Page ) => {
		const hooks = await Promise.all( framesOf( target ).map( hooksIn ) );
		return hooks.filter( ( names ) => names.includes( "styleTools.timeScale" ) ).length;
	};
	const registeredScripts = () =>
		worker.evaluate<number>(
			"chrome.scripting.getRegisteredContentScripts().then( ( scripts ) => scripts.length )"
		);
	const announcementsIn = ( frame: Frame ) =>
		frame.evaluate<number>( "window.announcements.length" );
	const shownLayers = ( target: Page ) => target.locator( "style-tools" ).count();

	const extensionWorlds = new Set<string>();
	const watchWorlds = async ( target: Page | Frame ) => {
		const cdp = await page.context().newCDPSession( target );
		cdp.on( "Runtime.executionContextCreated", ( { context } ) => {
			if ( context.name === "StyleTools" ) {
				extensionWorlds.add( String( context.auxData?.frameId ) );
			}
		} );
		await cdp.send( "Runtime.enable" );
		return cdp;
	};
	const pageSession = await watchWorlds( page );
	pageSession.on( "Runtime.executionContextsCleared", () => extensionWorlds.clear() );

	await inPopup( `
		const toggle = await waitFor( () =>
			[ ...document.querySelectorAll( "label.switch" ) ]
				.find( ( label ) => label.textContent.includes( "Premature injection" ) )
		);
		const input = toggle.querySelector( "input" );
		input.click();
		await waitFor( () => !input.checked );
		return true;
	` );
	assert.equal(
		await eventually( registeredScripts, ( count ) => count === 0 ),
		0,
		"turning Premature injection off unregisters every content script"
	);

	await page.goto( `${fixtureOrigin.replace( "localhost", "127.0.0.1" )}/frames.html` );
	await page.goto( `${fixtureOrigin}/frames.html` );
	await page.reload();
	await page.waitForTimeout( 1000 );
	await page.evaluate(
		"document.getElementById( 'cross' ).contentWindow.postMessage( { styleToolsWhoAreYou: true }, '*' )"
	);
	await page.waitForTimeout( 500 );
	for ( const frame of framesOf( page ) ) {
		assert.deepEqual( await hooksIn( frame ), [], `no hooks in ${frame.url()}` );
	}
	const [ , , crossFrame, nestedFrame ] = framesOf( page );
	for ( const frame of [ crossFrame, nestedFrame ] ) {
		const session = frame ? await watchWorlds( frame ).catch( () => null ) : null;
		await session?.detach();
	}
	assert.equal( extensionWorlds.size, 0, "no StyleTools world exists in the page or its frames" );
	assert.equal( await announcementsIn( page.mainFrame() ), 0, "no frame joins" );
	assert.equal( await shownLayers( page ), 0, "nothing is shown" );

	const popup = await inPopup<{ text: string; buttons: number; inputs: string[] }>( `
		return {
			text: document.body.innerText,
			buttons: [ ...document.querySelectorAll( "button" ) ].filter( ( button ) => button.textContent.trim() !== "Library" ).length,
			inputs: [ ...document.querySelectorAll( "input" ) ].map( ( input ) =>
				input.type + " " + input.closest( "label" )?.textContent.trim()
			)
		};
	` );
	assert.match( popup.text, /StyleTools[\s\S]*Open in DevTools/ );
	assert.equal( popup.buttons, 0, "with access to all sites, the popup asks for nothing" );
	assert.deepEqual(
		popup.inputs,
		[ "checkbox Premature injection" ],
		"the popup's only control is the Premature injection switch"
	);

	const styleTools = await openStyleTools();
	assert.equal(
		await eventually( () => shownLayers( page ), ( count ) => count === 1 ),
		1,
		"opening StyleTools in DevTools starts it"
	);
	const other = await page.context().newPage();
	await other.goto( `${fixtureOrigin}/frames.html` );
	await other.waitForTimeout( 800 );
	await page.bringToFront();
	assert.equal(
		await eventually( () => hookedFrames( page ), ( count ) => count === 4 ),
		4,
		"the hooks reach the page and every frame once StyleTools is opened"
	);
	assert.equal(
		await eventually( () => announcementsIn( page.mainFrame() ), ( count ) => count === 2 ),
		2,
		"both child frames join"
	);
	assert.equal(
		await eventually(
			() => announcementsIn( frameAt( page, "127.0.0.1" ) ),
			( count ) => count === 1
		),
		1,
		"the nested frame joins too"
	);

	await styleTools.view( "Inspect" );
	await page.mouse.move( 460, 84 );
	await settle();
	await page.mouse.click( 460, 84 );
	await settle();
	assert.match(
		await eventually( styleTools.text, ( text ) => crossButton.test( text ) ),
		crossButton,
		"an element inside a cross-origin frame is selected"
	);

	await page.reload();
	assert.equal(
		await eventually( () => hookedFrames( page ), ( count ) => count === 4, 8000 ),
		4,
		"a reload while StyleTools is open in DevTools injects again"
	);
	assert.equal(
		await eventually( () => shownLayers( page ), ( count ) => count === 1, 8000 ),
		1,
		"the layer comes back after the reload"
	);
	assert.equal(
		await eventually( () => announcementsIn( page.mainFrame() ), ( count ) => count === 2 ),
		2,
		"the child frames join again after the reload"
	);

	assert.equal( await registeredScripts(), 0, "opening StyleTools registers nothing" );
	assert.equal(
		await hookedFrames( other ),
		0,
		"a tab where StyleTools isn't open stays untouched"
	);
	assert.equal( await shownLayers( other ), 0 );

	await other.close();
	await page.bringToFront();
	assert.equal(
		await inPopup<boolean>( `
			const input = document.querySelector( "label.switch input" );
			if ( !input.checked ) input.click();
			await waitFor( () => input.checked );
			return input.checked;
		` ),
		true
	);
	assert.ok(
		await eventually( registeredScripts, ( count ) => count > 0 ) > 0,
		"turning Premature injection back on registers the content scripts"
	);
	await openPanel();
	assert.equal( await shownLayers( page ), 1, "StyleTools is shown before DevTools closes" );
	await closeDevtools();
	assert.equal(
		await eventually( () => shownLayers( page ), ( count ) => count === 0 ),
		0,
		"closing DevTools hides StyleTools even with Premature injection on"
	);
	console.log( "pass prematureInjection" );
} finally {
	clearTimeout( timeout );
	await session.close();
}
