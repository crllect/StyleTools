import assert from "node:assert/strict";
import { eventually, runTest } from "./harness.ts";

type Captured = {
	states: Record<string, string>;
	captions: string[];
	css: string;
	html: string;
};

type Look = {
	display: string;
	width: number;
	height: number;
	background: string;
	scale: string;
	itemOpacity: string;
	itemColor: string;
};

const readLook = `( () => {
	const root = document.querySelector( "body > :first-child" );
	const box = root.getBoundingClientRect();
	const style = getComputedStyle( root );
	const item = root.matches( ".item" ) ? root : root.querySelector( ".item" );
	const itemStyle = item ? getComputedStyle( item ) : null;
	return {
		display: style.display,
		width: box.width,
		height: box.height,
		background: style.backgroundColor,
		scale: style.scale,
		itemOpacity: itemStyle?.opacity ?? "",
		itemColor: itemStyle?.color ?? ""
	};
} )()`;

const liveLookOf = ( selector: string ) =>
	readLook.replace(
		"document.querySelector( \"body > :first-child\" )",
		`document.querySelector( ${JSON.stringify( selector )} )`
	);

const selectorTexts = `( () => {
	const texts = [];
	const walk = ( rules ) => {
		for ( const rule of rules ) {
			if ( rule.selectorText !== undefined ) texts.push( rule.selectorText );
			if ( rule.cssRules ) walk( rule.cssRules );
		}
	};
	for ( const sheet of document.styleSheets ) {
		try {
			walk( sheet.cssRules );
		} catch {
			texts.push( "unreadable" );
		}
	}
	return texts;
} )()`;

await runTest(
	"captureAccuracy",
	async ( { page, settle, inPanel, openStyleTools } ) => {
		await page.waitForFunction(
			"[ ...document.styleSheets ].some( ( sheet ) => sheet.href?.includes( 'remote' ) )"
		);
		const frameOf = () => {
			const frame = page.frames().find( ( candidate ) => candidate !== page.mainFrame() );
			if ( !frame ) throw new Error( "No child frame" );
			return frame;
		};
		await eventually(
			async () =>
				await frameOf()
					.evaluate( () =>
						[ ...document.styleSheets ].some( ( sheet ) =>
							sheet.href?.includes( "remote" )
						)
					)
					.catch( () => false ),
			Boolean
		);
		await page.mouse.move( 1100, 700 );
		const live = async ( selector: string ) => page.evaluate<Look>( liveLookOf( selector ) );
		const enabledLive = await live( "#enabled" );
		const disabledLive = await live( "#disabled-root" );
		const shadowLive = await page.evaluate<{ width: number; height: number }>( `( () => {
			const box = document.querySelector( "#host" ).shadowRoot.querySelector( "button" ).getBoundingClientRect();
			return { width: box.width, height: box.height };
		} )()` );
		const selectorsBefore = await page.evaluate<string[]>( selectorTexts );

		const styleTools = await openStyleTools();
		let hasComponentsView = false;
		const waitForToast = () =>
			inPanel<string>( `
				for ( let attempt = 0; attempt < 200; attempt++ ) {
					const text = panel.querySelector( ".toast" ).textContent;
					if ( /Captured|couldn't/.test( text ) ) return text;
					await new Promise( ( resolve ) => setTimeout( resolve, 50 ) );
				}
				return panel.querySelector( ".toast" ).textContent;
			` );
		const defaultDocument = () =>
			styleTools<string>(
				`return document.querySelector( '[aria-label="States"] iframe[data-state="default"]' )?.getAttribute( "srcdoc" ) ?? "";`
			);
		const ensureCaptureMode = async () => {
			const isCapturing = await styleTools<boolean>(
				`return document.querySelector( "[aria-label='Tools'] button[aria-label='Capture']" )?.getAttribute( "aria-pressed" ) === "true";`
			);
			if ( !isCapturing ) await page.keyboard.press( "c" );
			await settle();
		};
		const captureAt = async ( selector: string ): Promise<Captured> => {
			const box = await page.locator( selector ).first().boundingBox();
			if ( !box ) throw new Error( `No ${selector}` );
			const previous = await defaultDocument();
			await inPanel( `panel.querySelector( ".toast" ).textContent = "";` );
			await ensureCaptureMode();
			const x = box.x + box.width / 2;
			const y = box.y + box.height / 2;
			await page.mouse.move( x, y, { steps: 3 } );
			await page.waitForTimeout( 300 );
			await page.mouse.click( x, y );
			assert.match( await waitForToast(), /Captured/, `${selector} is captured` );
			if ( !hasComponentsView ) {
				await styleTools.view( "Components" );
				hasComponentsView = true;
			}
			return styleTools<Captured>( `
				const read = () => document.querySelector( '[aria-label="States"] iframe[data-state="default"]' )?.getAttribute( "srcdoc" ) ?? "";
				await waitFor( () => read() && read() !== ${JSON.stringify( previous )}, 8000 );
				await waitFor( () => {
					const save = [ ...document.querySelectorAll( "button" ) ].find( ( button ) =>
						button.textContent.includes( "Save to Library" )
					);
					return !save || !save.disabled;
				}, 15000 );
				return {
					states: Object.fromEntries(
						[ ...document.querySelectorAll( '[aria-label="States"] iframe' ) ].map( ( frame ) => [
							frame.dataset.state,
							frame.getAttribute( "srcdoc" )
						] )
					),
					captions: [ ...document.querySelectorAll( '[aria-label="States"] figcaption' ) ].map(
						( caption ) => caption.textContent.trim()
					),
					css: document.querySelector( '.components pre[aria-label="CSS code"]' )?.textContent ?? "",
					html: document.querySelector( '.components pre[aria-label="HTML code"]' )?.textContent ?? ""
				};
			` );
		};
		const lookIn = async ( document: string | undefined ) => {
			assert.ok( document, "the state has a tile" );
			const preview = await page.context().newPage();
			try {
				await preview.setViewportSize( { width: 1200, height: 800 } );
				await preview.setContent( document );
				return await preview.evaluate<Look>( readLook );
			} finally {
				await preview.close();
			}
		};
		const lookInPlainPage = async ( { css, html }: Captured ) => {
			const preview = await page.context().newPage();
			try {
				await preview.setContent( `<!doctype html><style>${css}</style>${html}` );
				return await preview.evaluate<Look>( readLook );
			} finally {
				await preview.close();
			}
		};

		const disabledRoot = await captureAt( "#disabled-root" );
		assert.equal(
			( await lookIn( disabledRoot.states.default ) ).background,
			enabledLive.background,
			"a disabled root's Default tile shows the enabled look"
		);
		assert.equal(
			( await lookIn( disabledRoot.states.disabled ) ).background,
			disabledLive.background,
			"and its Disabled tile shows the look it has on the page"
		);
		assert.match( disabledRoot.css, /&:disabled \{/, "the CSS has a :disabled block" );
		assert.doesNotMatch( disabledRoot.html, /disabled/, "the markup is the enabled component" );

		const fieldsetRoot = await captureAt( "#fieldset-root" );
		assert.equal(
			( await lookIn( fieldsetRoot.states.default ) ).background,
			enabledLive.background,
			"a root disabled by its fieldset is captured enabled"
		);
		assert.ok( fieldsetRoot.states.disabled, "and gets a Disabled tile" );

		const shadow = await captureAt( "#host button" );
		const shadowTile = await lookIn( shadow.states.default );
		assert.ok(
			Math.abs( shadowTile.width - shadowLive.width ) <= 1
				&& Math.abs( shadowTile.height - shadowLive.height ) <= 1,
			`a button in a shadow root keeps its size: ${
				JSON.stringify( [ shadowTile, shadowLive ] )
			}`
		);
		assert.doesNotMatch(
			shadow.css,
			/display: block;/,
			"a button made a flex item through a display: contents host keeps its own display"
		);
		assert.equal(
			( await lookInPlainPage( shadow ) ).display,
			"inline-block",
			"so the exported button is inline-block outside a flex parent"
		);

		const press = await captureAt( "#press" );
		assert.doesNotMatch(
			press.css,
			/&:active/,
			"a Pressed state that adds nothing has no block"
		);
		assert.ok(
			press.captions.includes( "Hover - Pressed" ),
			"and still reads Hover - Pressed"
		);

		const squeeze = await captureAt( "#squeeze" );
		const activeBlock = /&:active \{([^}]*)\}/.exec( squeeze.css )?.[1] ?? "";
		assert.match( activeBlock, /scale: 0\.96;/, "a distinct Pressed state keeps what it adds" );
		assert.doesNotMatch( activeBlock, /background/, "and drops what it repeats from Hover" );
		const squeezed = await lookIn( squeeze.states.pressed );
		assert.deepEqual(
			[ squeezed.background, squeezed.scale ],
			[ "rgb(191, 219, 254)", "0.96" ],
			"the Pressed tile still shows Hover and Pressed together"
		);

		const negatedItems = [
			[ "#menu .item", "0.5" ],
			[ "#solo .item", "0.4" ],
			[ "#far .item", "0.3" ],
			[ "#pulled .item", "0.25" ]
		] as const;
		for ( const [ selector, resting ] of negatedItems ) {
			const item = await captureAt( selector );
			const hovered = await lookIn( item.states.hover );
			assert.equal(
				( await lookIn( item.states.default ) ).itemOpacity,
				resting,
				`${selector}: the Default tile keeps the look outside hover`
			);
			assert.equal(
				hovered.itemOpacity,
				"1",
				`${selector}: a negation on an ancestor is forced in the Hover tile`
			);
			if ( selector === "#far .item" ) {
				assert.equal(
					hovered.itemColor,
					"rgb(220, 38, 38)",
					"a hover rule from a cross-origin sheet is forced"
				);
			}
			if ( selector === "#pulled .item" ) {
				assert.equal(
					hovered.itemColor,
					"rgb(22, 163, 74)",
					"a hover rule from an @imported cross-origin sheet is forced"
				);
			}
		}

		await page.keyboard.press( "c" );
		await page.mouse.move( 1100, 700 );
		await settle();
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
		const topSheetState = () =>
			page.evaluate<{ swapped: number; disabled: number; adopted: number }>( `( {
				swapped: document.querySelectorAll( "[data-st-forced-sheet]" ).length,
				disabled: [ ...document.styleSheets ].filter( ( sheet ) => sheet.disabled ).length,
				adopted: document.adoptedStyleSheets.length
			} )` );
		const frameSheetState = () =>
			frameOf().evaluate<{
				opacity: string;
				swapped: number;
				disabled: number;
				adopted: number;
			}>( `( {
				opacity: getComputedStyle( document.querySelector( "#frame-far .item" ) ).opacity,
				swapped: document.querySelectorAll( "[data-st-forced-sheet]" ).length,
				disabled: [ ...document.styleSheets ].filter( ( sheet ) => sheet.disabled ).length,
				adopted: document.adoptedStyleSheets.length
			} )` );
		for (
			const [ selector, resting ] of [
				[ "#solo", "0.4" ],
				[ "#menu", "0.5" ],
				[ "#far", "0.3" ],
				[ "#pulled", "0.25" ]
			] as const
		) {
			await styleTools(
				`chrome.devtools.inspectedWindow.eval( "inspect( document.querySelector( '${selector}' ) )" );`
			);
			await page.waitForTimeout( 400 );
			await send( { kind: "forceState", state: "hover" } );
			assert.equal(
				await eventually(
					async () => ( await live( `${selector} .item` ) ).itemOpacity,
					( opacity ) => opacity === "1"
				),
				"1",
				`${selector}: pinning Hover beats the page's :not(:hover)`
			);
			if ( selector === "#far" || selector === "#pulled" ) {
				const pinned = await eventually(
					topSheetState,
					( state ) => state.swapped === 1 && state.disabled === 1
				);
				assert.deepEqual(
					{ swapped: pinned.swapped, disabled: pinned.disabled },
					{ swapped: 1, disabled: 1 },
					`${selector}: the pin swaps the cross-origin link for an inline copy`
				);
			}
			await send( { kind: "forceState", state: "default" } );
			assert.equal(
				await eventually(
					async () => ( await live( `${selector} .item` ) ).itemOpacity,
					( opacity ) => opacity === resting
				),
				resting,
				`${selector}: unpinning brings the page's look back`
			);
			if ( selector === "#far" || selector === "#pulled" ) {
				const restored = await eventually(
					topSheetState,
					( state ) => state.swapped === 0 && state.disabled === 0
				);
				assert.deepEqual(
					{ swapped: restored.swapped, disabled: restored.disabled },
					{ swapped: 0, disabled: 0 },
					`${selector}: unpinning restores the cross-origin link`
				);
			}
		}

		await send( { kind: "mode", mode: "select" } );
		await styleTools.view( "Inspect" );
		await page.waitForTimeout( 1500 );
		await page.locator( "#far-frame" ).scrollIntoViewIfNeeded();
		await settle();
		const frameBox = await page.locator( "#far-frame" ).boundingBox();
		if ( !frameBox ) throw new Error( "No child frame" );
		await page.mouse.click( frameBox.x + 32, frameBox.y + 32 );
		await settle();
		const frameSelection = await eventually(
			() =>
				styleTools<string>(
					`return document.querySelector( ".selectionHeader .selector" )?.textContent ?? "";`
				),
			( text ) => /item|frame-far/.test( text )
		);
		assert.match(
			frameSelection,
			/item|frame-far/,
			"the item inside the child frame is selected"
		);
		await send( { kind: "forceState", state: "hover" } );
		assert.deepEqual(
			await eventually(
				frameSheetState,
				( state ) => state.opacity === "1" && state.swapped === 1 && state.disabled === 1
			),
			{ opacity: "1", swapped: 1, disabled: 1, adopted: 1 },
			"pinning Hover in a child frame swaps the cross-origin link in that frame"
		);
		await send( { kind: "forceState", state: "default" } );
		assert.deepEqual(
			await eventually(
				frameSheetState,
				( state ) =>
					state.opacity === "0.3"
					&& state.swapped === 0
					&& state.disabled === 0
					&& state.adopted === 0
			),
			{ opacity: "0.3", swapped: 0, disabled: 0, adopted: 0 },
			"unpinning in a child frame restores the cross-origin link and removes the pin sheets"
		);

		assert.deepEqual(
			await page.evaluate<string[]>( selectorTexts ),
			selectorsBefore,
			"every page rule keeps its selector"
		);
		assert.deepEqual(
			await topSheetState(),
			{ swapped: 0, disabled: 0, adopted: 0 },
			"capturing and pinning leave no sheets behind"
		);
	},
	"capture-accuracy.html",
	240_000
);
