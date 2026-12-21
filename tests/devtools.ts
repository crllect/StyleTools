import assert from "node:assert/strict";
import { eventually, openTestSession } from "./harness.ts";

const session = await openTestSession( "pause.html" );
const timeout = setTimeout( () => {
	console.error( "timeout devtools" );
	void session.close().finally( () => process.exit( 1 ) );
}, 90_000 );

try {
	const { page, settle, inTarget, extensionOrigin } = session;
	const inDevtools = await inTarget( ( target ) =>
		target.type === "page" && target.url.startsWith( "devtools://" )
	);
	const elementsSelection = () =>
		inDevtools<string | null>( `
			const legacy = await import( "./ui/legacy/legacy.js" );
			const sdk = await import( "./core/sdk/sdk.js" );
			const node = legacy.Context.Context.instance().flavor( sdk.DOMModel.DOMNode );
			return node ? node.getAttribute( "id" ) ?? node.nodeName() : null;
		` );

	assert.equal(
		await page.locator( "style-tools" ).count(),
		0,
		"nothing on the page before the tab is opened"
	);

	const panelIds = await inDevtools<string[]>( `
		const legacy = await import( "./ui/legacy/legacy.js" );
		const view = legacy.InspectorView.InspectorView.instance();
		const ids = view.tabbedPane.tabs.map( ( tab ) => tab.id );
		const ours = ids.find( ( id ) => id.endsWith( "StyleTools" ) );
		if ( ours ) await view.showPanel( ours );
		return ids;
	` );
	assert.ok(
		panelIds.some( ( id ) => id.endsWith( "StyleTools" ) ),
		"StyleTools is a DevTools tab"
	);
	const inPanel = await inTarget( ( target ) =>
		target.url === `${extensionOrigin}/pages/devtools/panel.html`
	);
	const panelText = ( pattern: RegExp ) =>
		inPanel<string>( `
			await waitFor( () => ${pattern}.test( document.body?.innerText.replace( /\\s+/g, " " ) ?? "" ) );
			return document.body.innerText.replace( /\\s+/g, " " );
		` );
	const railPressed = ( label: string, expected: string ) =>
		eventually(
			() =>
				inPanel<string | null>(
					`return document.querySelector( "[aria-label='Tools'] button[aria-label='${label}']" )?.getAttribute( "aria-pressed" ) ?? null;`
				),
			( value ) => value === expected
		);
	assert.match(
		await panelText( /Motion/ ),
		/Home Inspect Measure Components Colors Motion/,
		"the full UI runs in DevTools"
	);
	assert.equal(
		await eventually( () => page.locator( "style-tools" ).count(), ( count ) => count === 1 ),
		1,
		"opening the tab turns StyleTools on for the page"
	);

	await inPanel(
		`chrome.devtools.inspectedWindow.eval( "inspect( document.getElementById( 'button' ) )" );`
	);
	assert.match(
		await panelText( /Get started/ ),
		/Get started ?#button/,
		"selecting in Elements selects in StyleTools"
	);

	await inDevtools( `
		const elements = await import( "./panels/elements/elements.js" );
		const pane = elements.ElementsPanel.ElementsPanel.instance().sidebarPaneView.tabbedPane();
		pane.selectTab( pane.tabs.find( ( tab ) => tab.id === "style-tools" ).id );
	` );
	const inSidebar = await inTarget( ( target ) =>
		target.url === `${extensionOrigin}/pages/devtools/sidebar.html`
	);
	assert.match(
		await inSidebar<string>( `
			await waitFor( () => /Get started/.test( document.body?.innerText ?? "" ) );
			return document.body.innerText.replace( /\\s+/g, " " );
		` ),
		/Get started.*States.*Box.*Width/is,
		"the Elements sidebar shows the same element in CSS terms"
	);

	await inPanel( `( await waitFor( () => byText( "button", "Hover" ) ) ).click();` );
	await settle();
	assert.equal(
		await page.evaluate<string>(
			`getComputedStyle( document.getElementById( "button" ) ).backgroundColor`
		),
		"rgb(29, 78, 216)",
		"states can be forced from DevTools"
	);
	await inPanel( `byText( "button", "Default" ).click();` );

	await inPanel(
		`document.querySelector( "[aria-label='Tools'] button[aria-label='Select']" ).click();`
	);
	assert.equal( await railPressed( "Select", "true" ), "true", "Select turns on from the rail" );
	const ticks = await page.locator( "#ticks" ).boundingBox();
	if ( !ticks ) throw new Error( "No ticks box" );
	await page.mouse.click( ticks.x + ticks.width / 2, ticks.y + ticks.height / 2 );
	await panelText( /#ticks/ );
	await inPanel( `byText( "button", "Reveal in Elements" ).click();` );
	await settle();
	assert.equal( await elementsSelection(), "ticks", "Reveal in Elements selects the same node" );

	await inDevtools( `
		const sdk = await import( "./core/sdk/sdk.js" );
		const elements = await import( "./panels/elements/elements.js" );
		const model = sdk.TargetManager.TargetManager.instance().primaryPageTarget().model( sdk.DOMModel.DOMModel );
		const documentNode = await model.requestDocument();
		const host = model.nodeForId( await model.querySelector( documentNode.id, "style-tools" ) );
		await host.getSubtree( -1, true );
		const shadow = host.shadowRoots()[0];
		const shield = model.nodeForId( await model.querySelector( shadow.id, ".shield" ) );
		elements.ElementsPanel.ElementsPanel.instance().selectDOMNode( shield, true );
	` );
	await page.waitForTimeout( 800 );
	assert.equal(
		await railPressed( "Select", "false" ),
		"false",
		"when DevTools picks StyleTools' own layer, StyleTools' mouse tool steps aside"
	);
	assert.equal(
		await elementsSelection(),
		"ticks",
		"and Elements goes back to the real selection"
	);

	await inPanel(
		`( await waitFor( () => document.querySelector( "[aria-label='Tools'] button[aria-label='Pause']" ) ) ).click();`
	);
	await inPanel(
		`await waitFor( () => document.querySelector( "[aria-label='Tools'] button[aria-label='Pause']" ).getAttribute( "aria-pressed" ) === "true" );`
	);
	const before = await page.evaluate<string>( `document.getElementById( "ticks" ).textContent` );
	await page.waitForTimeout( 400 );
	assert.equal(
		await page.evaluate<string>( `document.getElementById( "ticks" ).textContent` ),
		before,
		"the page can be paused from DevTools"
	);
	await inPanel(
		`document.querySelector( "[aria-label='Tools'] button[aria-label='Pause']" ).click();`
	);
	await inPanel(
		`byText( ".viewTab", "Home" ).click(); ( await waitFor( () => byText( "label", "Link rail tools and tabs" ) ) ).querySelector( "input" ).click();`
	);
	await page.keyboard.press( "m" );
	assert.equal(
		await inPanel<string>( `
			await waitFor( () => document.querySelector( ".viewTab[aria-selected='true']" )?.textContent === "Measure" );
			return document.querySelector( ".viewTab[aria-selected='true']" ).textContent;
		` ),
		"Measure",
		"picking a tool on the page opens its view in DevTools"
	);
	await inPanel( `byText( ".viewTab", "Inspect" ).click();` );
	await settle();
	assert.equal(
		await railPressed( "Select", "true" ),
		"true",
		"and picking a view in DevTools picks its tool on the page"
	);
	console.log( "pass devtools" );
} finally {
	clearTimeout( timeout );
	await session.close();
}
