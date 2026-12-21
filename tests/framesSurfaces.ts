import assert from "node:assert/strict";
import { contentRectIn, edgeMidpoints, hasColorNear, isAccent, loadedFrameAt, placedIn, rectIn } from "./frameRects.ts";
import { eventually, runTest } from "./harness.ts";

type PageState = {
	layers: { label: string; frame: string | null }[];
	fonts: string[];
	explanation: { name: string; contexts: { name: string; reason: string }[] } | null;
};

await runTest(
	"framesSurfaces",
	async ( { page, settle, inPanel, openStyleTools } ) => {
		const styleTools = await openStyleTools();
		const frame = await loadedFrameAt( page.mainFrame(), "#surfaces" );
		await page.waitForTimeout( 800 );
		const frameRect = await contentRectIn( page.mainFrame(), "#surfaces" );
		const inFrame = async ( selector: string ) =>
			placedIn( frameRect, await rectIn( frame, selector ) );
		const pageState = () =>
			styleTools<PageState>( `
				return await chrome.runtime.sendMessage( {
					type: "toolState",
					tabId: chrome.devtools.inspectedWindow.tabId,
					tool: "Page"
				} );
			` );

		const colors = await styleTools<{ colors: { hex: string }[] }>( `
			return await chrome.runtime.sendMessage( {
				type: "scanColors",
				tabId: chrome.devtools.inspectedWindow.tabId,
				countsOpacity: false
			} );
		` );
		assert.ok(
			colors.colors.some( ( { hex } ) => hex.toLowerCase() === "#c0ffee" ),
			"the Colors scan includes a color used only inside a cross-origin frame"
		);

		await styleTools.view( "Page" );
		await styleTools( `( await waitFor( () => byText( "button", "Rescan page" ) ) ).click();` );
		const scanned = await eventually(
			pageState,
			( state ) => state.layers.some( ( layer ) => /div#raised/.test( layer.label ) )
		);
		const raised = scanned.layers.find( ( layer ) => /div#raised/.test( layer.label ) );
		assert.match( raised?.label ?? "", /^7\s+div#raised/, "the frame's z-index is listed" );
		assert.ok( raised?.frame, "and says which frame it is in" );
		assert.ok(
			scanned.fonts.some( ( font ) => font.startsWith( "Frame Serif" ) ),
			`the frame's font is listed (${scanned.fonts.join( ", " )})`
		);

		const raisedRect = await inFrame( "#raised" );
		await styleTools(
			`( await waitFor( () => byText( "button", "Explain an element" ) ) ).click();`
		);
		await page.mouse.click( raisedRect.left + 10, raisedRect.top + 10 );
		const explained = await eventually( pageState, ( state ) => state.explanation !== null );
		assert.match(
			explained.explanation?.name ?? "",
			/div#raised/,
			"Explain picks inside the frame"
		);
		assert.ok(
			explained.explanation?.contexts.some( ( context ) =>
				/iframe#surfaces/.test( context.name )
			),
			"and lists the iframe as a context"
		);

		await styleTools.view( "Inspect" );
		const label = await inFrame( "#frame-label" );
		await page.mouse.move( label.left + 4, label.top + 4 );
		await page.mouse.move( label.left + 5, label.top + 5 );
		const stackLabels = () =>
			inPanel<string[]>(
				`return [ ...panel.querySelectorAll( ".stackItem" ) ].map( ( item ) => item.textContent );`
			);
		const stack = await eventually(
			stackLabels,
			( labels ) => labels.some( ( entry ) => /span#frame-label/.test( entry ) )
		);
		assert.ok(
			stack.some( ( entry ) => /button#frame-button/.test( entry ) ),
			`the stack picker lists the elements inside the frame (${stack.join( ", " )})`
		);
		await page.mouse.move( 1150, 780 );

		await styleTools.view( "Components" );
		await page.keyboard.press( "c" );
		await settle();
		await page.mouse.move( label.left + 4, label.top + 4 );
		await page.mouse.move( label.left + 5, label.top + 5 );
		const accentNear = ( x: number, y: number ) => hasColorNear( inPanel, x, y, isAccent );
		const button = edgeMidpoints( await inFrame( "#frame-button" ) );
		assert.ok(
			await eventually( () => accentNear( button.left.x, button.left.y ), Boolean ),
			"Capture outlines the promoted button, not the span under the pointer"
		);
		await page.keyboard.press( "ArrowUp" );
		const wrapper = edgeMidpoints( await inFrame( "#frame-wrapper" ) );
		assert.ok(
			await eventually( () => accentNear( wrapper.left.x, wrapper.left.y ), Boolean ),
			"Up moves the capture target to the parent inside the frame"
		);
		await page.keyboard.press( "c" );
	},
	"frames-surfaces.html",
	90_000
);
