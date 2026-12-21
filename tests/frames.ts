import assert from "node:assert/strict";
import type { PageRect } from "./frameRects.ts";
import { contentRectIn, edgeMidpoints, hasColorNear, isDistanceRed, placedIn, rectIn } from "./frameRects.ts";
import { eventually, openTestSession } from "./harness.ts";

const session = await openTestSession( "frames.html" );
const timeout = setTimeout( () => {
	console.error( "timeout frames" );
	void session.close().finally( () => process.exit( 1 ) );
}, 90_000 );

try {
	const { page, openPanel, settle, openStyleTools, closeDevtools, inTarget, inPanel } = session;
	let styleTools: Awaited<ReturnType<typeof openStyleTools>> | null = null;
	const panelText = async () => styleTools ? styleTools.text() : "";
	const textMatching = ( pattern: RegExp ) =>
		eventually( panelText, ( text ) => pattern.test( text ) );
	const selected = async () =>
		await styleTools<string>?.(
			`return document.querySelector( ".selectionHeader .selector" )?.textContent ?? "";`
		) ?? "";
	const crossButton = /iframe#cross .*#cross-button/;
	const clickInStyleTools = async ( selector: string, label: string ) => {
		await styleTools?.(
			`( await waitFor( () => [ ...document.querySelectorAll( ${
				JSON.stringify( selector )
			} ) ].find( ( element ) => element.textContent.trim() === ${
				JSON.stringify( label )
			} ) ) ).click();`
		);
		await settle();
	};
	const frameAt = ( url: string ) => {
		const frame = page.frames().find( ( candidate ) => candidate.url().includes( url ) );
		if ( !frame ) throw new Error( `No frame at ${url}` );
		return frame;
	};
	const crossFrame = () => frameAt( "127.0.0.1" );
	const nestedFrame = () => {
		const frame = crossFrame().childFrames()[0];
		if ( !frame ) throw new Error( "No nested frame" );
		return frame;
	};
	const slowedBy = async ( frame: ReturnType<typeof frameAt> ) => {
		await frame.evaluate(
			"document.dispatchEvent( new CustomEvent( 'st-time-scale', { detail: JSON.stringify( { kind: 'rate', rate: 0.1 } ) } ) )"
		);
		const elapsed = await frame.evaluate<number>( "window.elapsedOnPageClock()" );
		await frame.evaluate(
			"document.dispatchEvent( new CustomEvent( 'st-time-scale', { detail: JSON.stringify( { kind: 'restore' } ) } ) )"
		);
		return elapsed;
	};

	const announcementsIn = ( frame: ReturnType<typeof frameAt> ) =>
		frame.evaluate<number>( "window.announcements.length" );
	const railPressed = async ( label: string ) =>
		await styleTools<string>?.(
			`return document.querySelector( "[aria-label='Tools'] button[aria-label='${label}']" )?.getAttribute( "aria-pressed" ) ?? "";`
		) ?? "";
	const railPressedEventually = ( label: string ) =>
		eventually( () => railPressed( label ), ( pressed ) => pressed === "true" );

	await page.waitForTimeout( 800 );
	await page.evaluate(
		"document.getElementById( 'cross' ).contentWindow.postMessage( { styleToolsWhoAreYou: true }, '*' )"
	);
	await page.waitForTimeout( 500 );
	assert.equal(
		await announcementsIn( page.mainFrame() ),
		0,
		"frames say nothing to the page while StyleTools is inactive, even when a page script asks"
	);
	assert.equal(
		await page.locator( "style-tools" ).count(),
		0,
		"nothing is shown before it is asked for"
	);
	for (
		const frame of [ page.mainFrame(), frameAt( "frame-inner" ), crossFrame(), nestedFrame() ]
	) {
		const elapsed = await slowedBy( frame );
		assert.ok(
			elapsed > 30 && elapsed < 80,
			`clock hooks are present from document start in ${frame.url()} (${elapsed}ms)`
		);
	}

	await openPanel();
	styleTools = await openStyleTools();
	assert.equal(
		await eventually( () => announcementsIn( page.mainFrame() ), ( count ) => count === 2 ),
		2,
		"both child frames join once active"
	);
	assert.equal(
		await eventually( () => announcementsIn( crossFrame() ), ( count ) => count === 1 ),
		1,
		"the nested frame joins too"
	);
	await page.evaluate( "window.postMessage( { styleToolsFrame: 'forged' }, '*' )" );
	await styleTools.view( "Inspect" );

	await page.mouse.move( 460, 84 );
	await settle();
	await page.mouse.click( 460, 84 );
	await settle();
	assert.match(
		await textMatching( crossButton ),
		crossButton,
		"an element inside a cross-origin frame is selected"
	);
	await page.screenshot( { path: "artifacts/frames.png" } );

	await page.keyboard.press( "ArrowUp" );
	await settle();
	assert.doesNotMatch(
		await eventually( selected, ( selector ) => !/#cross-button/.test( selector ) ),
		/#cross-button/,
		"Up walks to the parent in a frame"
	);
	await page.keyboard.press( "ArrowDown" );
	await settle();
	assert.match(
		await textMatching( crossButton ),
		crossButton,
		"Down walks back into the child"
	);

	await styleTools.view( "Motion" );
	await clickInStyleTools( ".miniButton", "0.1×" );
	await page.waitForTimeout( 500 );
	const slowedInFrame = await nestedFrame().evaluate<number>( "window.elapsedOnPageClock()" );
	assert.ok(
		slowedInFrame > 30 && slowedInFrame < 80,
		`the nested frame follows the top frame's speed (${slowedInFrame}ms)`
	);
	await clickInStyleTools( ".miniButton", "1×" );

	await styleTools.view( "Page" );
	const hasOutline = () =>
		nestedFrame().evaluate<boolean>( "Boolean( document.getElementById( 'st-outline' ) )" );
	await clickInStyleTools( "label", "Outline every element" );
	assert.ok( await eventually( hasOutline, Boolean ), "outlines reach the nested frame" );
	await clickInStyleTools( "label", "Outline every element" );
	assert.ok(
		!await eventually( hasOutline, ( outlined ) => !outlined ),
		"turning outlines off reaches the nested frame"
	);

	await crossFrame().focus( "#cross-button" );
	await page.keyboard.press( "m" );
	await settle();
	assert.equal(
		await railPressedEventually( "Measure" ),
		"true",
		"M pressed inside a frame reaches the rail"
	);
	await crossFrame().evaluate(
		"document.dispatchEvent( new KeyboardEvent( 'keydown', { key: 'v', bubbles: true } ) )"
	);
	await settle();
	assert.equal(
		await railPressed( "Measure" ),
		"true",
		"a key faked by the frame's page is ignored"
	);
	await page.keyboard.press( "v" );
	await settle();
	assert.equal( await railPressedEventually( "Select" ), "true" );

	await styleTools.view( "Inspect" );
	await page.mouse.click( 450, 215 );
	await settle();
	const innerButton = /iframe#cross › iframe#nested .*#inner-button/;
	assert.match(
		await textMatching( innerButton ),
		innerButton,
		"nested cross-origin frames chain"
	);

	const inStyleTools = styleTools;
	const sidePanelText = await inStyleTools<string>( `
		await waitFor( () => document.querySelector( '[aria-label="Selection"]' ) );
		return document.body.innerText.replace( /\\s+/g, " " );
	` );
	assert.match( sidePanelText, /Home Inspect Measure/ );
	assert.match( sidePanelText, /#inner-button/ );
	assert.match(
		sidePanelText,
		/iframe#cross › iframe#nested .*Inner/,
		"the frame path leads the selection"
	);
	assert.match(
		sidePanelText,
		/Padding 10px, 20px/,
		"padding is read from inside the nested cross-origin frame"
	);

	const treePath = () =>
		inStyleTools<string>( `
			const rows = [ ...document.querySelectorAll( "[aria-label=Tree] .treeItem" ) ].filter( ( row ) =>
				row.getAttribute( "aria-expanded" ) === "true" || row.getAttribute( "aria-current" ) === "true"
			);
			return rows.map( ( row ) => row.querySelector( ".treeName" )?.textContent ?? "" ).join( " " );
		` );
	assert.match(
		await eventually( treePath, ( path ) => /inner-button/.test( path ) ),
		/^body iframe#cross body iframe#nested body button#inner-button$/,
		"the tree runs from the top body through both iframes to the selection"
	);
	await clickInStyleTools( "[aria-label=Tree] .treeItem .treeName", "button#cross-button" );
	assert.match(
		await textMatching( crossButton ),
		crossButton,
		"a tree row in another frame selects that element"
	);

	const sameFrame = () => {
		const frame = page.frames().find( ( candidate ) =>
			candidate.url().endsWith( "/frame-inner.html" )
		);
		if ( !frame ) throw new Error( "No same-origin frame" );
		return frame;
	};
	const redNear = ( x: number, y: number ) => hasColorNear( inPanel, x, y, isDistanceRed );
	const assertDistanceTo = async ( rect: PageRect, what: string ) => {
		const { left } = edgeMidpoints( rect );
		assert.ok(
			await eventually( () => redNear( left.x, left.y ), Boolean ),
			`holding Alt draws the distance to ${what}`
		);
	};
	const sameButton = placedIn(
		await contentRectIn( page.mainFrame(), "#same" ),
		await rectIn( sameFrame(), "#inner-button" )
	);
	const crossContent = await contentRectIn( page.mainFrame(), "#cross" );
	const crossTarget = placedIn( crossContent, await rectIn( crossFrame(), "#cross-button" ) );
	const nestedTarget = placedIn(
		placedIn( crossContent, await contentRectIn( crossFrame(), "#nested" ) ),
		await rectIn( nestedFrame(), "#inner-button" )
	);
	await page.evaluate( `( () => {
		const box = document.createElement( "div" );
		box.id = "top-target";
		box.style.cssText = "position: absolute; left: 40px; top: 480px; width: 100px; height: 40px; background: #dddddd;";
		document.body.append( box );
	} )()` );
	const topTarget = await rectIn( page.mainFrame(), "#top-target" );
	await page.mouse.click( sameButton.left + 10, sameButton.top + 10 );
	await settle();
	assert.match(
		await eventually( selected, ( selector ) => /#inner-button/.test( selector ) ),
		/#inner-button/,
		"a button in the same-origin frame is selected"
	);
	await page.keyboard.down( "Alt" );
	for (
		const [ rect, what ] of [
			[ crossTarget, "a button in a cross-origin frame" ],
			[ nestedTarget, "a button in a nested frame" ],
			[ topTarget, "an element on the top page" ]
		] as const
	) {
		await page.mouse.move( rect.left + rect.width / 2, rect.top + rect.height / 2 );
		await settle();
		await assertDistanceTo( rect, what );
	}
	const gapY = ( Math.max( sameButton.top, crossTarget.top )
		+ Math.min( sameButton.top + sameButton.height, crossTarget.top + crossTarget.height ) )
		/ 2;
	await page.mouse.move( crossTarget.left + 10, crossTarget.top + 10 );
	await settle();
	const sameRight = sameButton.left + sameButton.width;
	assert.ok(
		await eventually(
			() => redNear( sameRight + ( crossTarget.left - sameRight ) / 4, gapY ),
			Boolean
		),
		"the gap line runs between elements in two different frames"
	);
	await page.keyboard.up( "Alt" );
	await page.evaluate( "document.getElementById( 'top-target' ).remove()" );

	const onlyTokens = ( messages: string[] ) =>
		messages.every( ( message ) => {
			const data: unknown = JSON.parse( message );
			if ( typeof data !== "object" || data === null ) return false;
			const entries = Object.entries( data );
			return entries.length === 1
				&& ( ( entries[0]?.[0] === "styleToolsFrame"
					&& typeof entries[0]?.[1] === "string" )
					|| ( entries[0]?.[0] === "styleToolsWhoAreYou" && entries[0]?.[1] === true ) );
		} );
	for (
		const frame of [ page.mainFrame(), frameAt( "frame-inner" ), crossFrame(), nestedFrame() ]
	) {
		const messages = await frame.evaluate<string[]>( "window.messages" );
		assert.ok(
			onlyTokens( messages ),
			`only routing tokens cross into ${frame.url()}: ${messages.join( ", " )}`
		);
	}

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
	const selectInElements = ( documentPart: string, selector: string ) =>
		inDevtools<boolean>( `
			const sdk = await import( "./core/sdk/sdk.js" );
			const elements = await import( "./panels/elements/elements.js" );
			for ( const target of sdk.TargetManager.TargetManager.instance().targets() ) {
				const model = target.model( sdk.DOMModel.DOMModel );
				const documentNode = model ? await model.requestDocument() : null;
				if ( !documentNode?.documentURL.includes( ${
			JSON.stringify( documentPart )
		} ) ) continue;
				const id = await model.querySelector( documentNode.id, ${
			JSON.stringify( selector )
		} );
				if ( !id ) continue;
				elements.ElementsPanel.ElementsPanel.instance().selectDOMNode( model.nodeForId( id ), true );
				return true;
			}
			return false;
		` );
	assert.ok(
		await selectInElements( "frame-inner.html", "#inner-button" ),
		"Elements can select inside the nested frame"
	);
	assert.match(
		await textMatching( innerButton ),
		innerButton,
		"picking a node of a nested cross-origin frame in Elements selects it in StyleTools"
	);
	assert.ok( await selectInElements( "frame-cross.html", "#cross-button" ) );
	assert.match(
		await textMatching( crossButton ),
		crossButton,
		"Elements and StyleTools stay in sync across frames"
	);
	assert.ok( await selectInElements( "frames.html", "body" ) );
	assert.equal(
		await eventually( elementsSelection, ( id ) => id === "BODY", 15_000 ),
		"BODY"
	);
	await page.mouse.click( 450, 215 );
	await settle();
	await textMatching( innerButton );
	await clickInStyleTools( "button", "Reveal in Elements" );
	assert.equal(
		await eventually( elementsSelection, ( id ) => id === "inner-button", 15_000 ),
		"inner-button",
		"Reveal in Elements selects the node inside the nested frame"
	);

	await closeDevtools();
	assert.equal(
		await eventually( () => page.locator( "style-tools" ).count(), ( count ) => count === 0 ),
		0,
		"closing DevTools hides StyleTools"
	);

	console.log( "pass frames" );
} finally {
	clearTimeout( timeout );
	await session.close();
}
