import assert from "node:assert/strict";
import { runTest } from "./harness.ts";

type Captured = { states: Record<string, string>; variants: string[]; css: string };

type Look = Record<string, string | number>;

const lookOf = ( selector: string, hoverAt?: { x: number; y: number } ) => ( {
	selector,
	hoverAt
} );

const readLook = `( () => {
	const root = document.querySelector( "body > :first-child" ) ?? document.body;
	const rootBox = root.getBoundingClientRect();
	const part = ( query ) => root.matches( query ) ? root : root.querySelector( query );
	const style = ( query, pseudoElement ) => {
		const element = part( query );
		return element ? getComputedStyle( element, pseudoElement ) : null;
	};
	const offset = ( query ) => {
		const element = part( query );
		return element ? Math.round( element.getBoundingClientRect().left - rootBox.left ) : -1;
	};
	const width = ( query ) => {
		const element = part( query );
		return element ? Math.round( element.getBoundingClientRect().width ) : -1;
	};
	return {
		color: style( ":scope" )?.color ?? "",
		background: style( ":scope" )?.backgroundColor ?? "",
		opacity: style( ":scope" )?.opacity ?? "",
		width: Math.round( rootBox.width ),
		height: Math.round( rootBox.height ),
		outlineStyle: style( ":scope" )?.outlineStyle ?? "",
		outlineColor: style( ":scope" )?.outlineColor ?? "",
		labelColor: style( "p" )?.color ?? "",
		beforeOpacity: style( ":scope", "::before" )?.opacity ?? "",
		afterContent: style( ":scope", "::after" )?.content ?? "",
		fillWidth: width( ":scope > div" ),
		iconOffset: offset( "span:last-child" ),
		firstTransform: style( "span:nth-child(1)" )?.transform ?? "",
		secondTransform: style( "span:nth-child(2)" )?.transform ?? "",
		tipDisplay: style( "span" )?.display ?? "",
		tipBackground: style( "span" )?.backgroundColor ?? "",
		tipEmphasis: style( "b" )?.color ?? "",
		iconColor: style( "svg" )?.color ?? "",
		labelWeight: style( "button > span, :scope > span" )?.fontWeight ?? "",
		nestedDisplay: style( "i" )?.display ?? "",
		nestedColor: style( "i" )?.color ?? "",
		partColor: style( "button" )?.color ?? "",
		partBefore: style( "button", "::before" )?.backgroundColor ?? ""
	};
} )()`;

const selectorTexts = `( () => {
	const texts = [];
	const walk = ( rules ) => {
		for ( const rule of rules ) {
			if ( rule.selectorText !== undefined ) texts.push( rule.selectorText );
			if ( rule.cssRules ) walk( rule.cssRules );
		}
	};
	const roots = [
		document,
		...[ ...document.querySelectorAll( "*:not(style-tools)" ) ].flatMap( ( element ) =>
			element.shadowRoot ? [ element.shadowRoot ] : []
		)
	];
	roots.forEach( ( root ) => [ ...root.styleSheets ].forEach( ( sheet ) => walk( sheet.cssRules ) ) );
	return texts;
} )()`;

const scoped = ( selector: string ) =>
	readLook.replace(
		"document.querySelector( \"body > :first-child\" ) ?? document.body",
		`document.querySelector( ${JSON.stringify( selector )} )`
	);

await runTest(
	"captureStates",
	async ( { page, settle, inPanel, inTarget, extensionOrigin, openStyleTools } ) => {
		const devtoolsPage = await inTarget( ( target ) =>
			target.url === `${extensionOrigin}/pages/devtools/devtools.html`
		);
		await devtoolsPage( `
			const port = chrome.runtime.connect( { name: "sidePanel" } );
			port.postMessage( { kind: "mode", tabId: chrome.devtools.inspectedWindow.tabId, mode: null } );
			await new Promise( ( resolve ) => setTimeout( resolve, 100 ) );
			port.disconnect();
		` );
		await settle();
		const liveLooks = new Map<string, Look>();
		const readLive = async ( { selector, hoverAt }: ReturnType<typeof lookOf> ) => {
			if ( hoverAt ) await page.hover( selector, { position: hoverAt } );
			else await page.mouse.move( 5, 5 );
			await page.waitForTimeout( 100 );
			const look = await page.evaluate<Look>( scoped( selector ) );
			await page.mouse.move( 5, 5 );
			return look;
		};
		for (
			const target of [
				lookOf( "#cascade", { x: 4, y: 4 } ),
				lookOf( "#layered", { x: 4, y: 4 } ),
				lookOf( "#hosted", { x: 4, y: 4 } ),
				lookOf( "#card", { x: 4, y: 4 } ),
				lookOf( "#progress", { x: 2, y: 2 } ),
				lookOf( "#mover", { x: 4, y: 4 } ),
				lookOf( "#pair", { x: 4, y: 4 } ),
				lookOf( "#neg", { x: 4, y: 4 } ),
				lookOf( "#hinted", { x: 4, y: 4 } )
			]
		) {
			liveLooks.set( target.selector, await readLive( target ) );
		}
		const live = ( selector: string ) => liveLooks.get( selector ) ?? {};
		const negDefault = await readLive( lookOf( "#neg" ) );
		const toolbarLive = await readLive( lookOf( "#toolbar" ) );
		await settle();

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
		const captured = async ( previous: string ) => {
			assert.match( await waitForToast(), /Captured/ );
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
					variants: [ ...document.querySelectorAll( '[aria-label="Variants"] iframe' ) ].map( ( frame ) =>
						frame.getAttribute( "srcdoc" )
					),
					css: document.querySelector( '.components pre[aria-label="CSS code"]' )?.textContent ?? ""
				};
			` );
		};
		const captureAt = async ( selector: string, at: "center" | { x: number; y: number } ) => {
			const box = await page.locator( selector ).boundingBox();
			if ( !box ) throw new Error( `No ${selector}` );
			const previous = await defaultDocument();
			await inPanel( `panel.querySelector( ".toast" ).textContent = "";` );
			await ensureCaptureMode();
			const x = at === "center" ? box.x + box.width / 2 : box.x + at.x;
			const y = at === "center" ? box.y + box.height / 2 : box.y + at.y;
			await page.mouse.move( x, y, { steps: 3 } );
			await page.waitForTimeout( 300 );
			await page.mouse.click( x, y );
			return captured( previous );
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

		for ( const selector of [ "#cascade", "#layered", "#hosted" ] ) {
			const { states } = await captureAt( selector, { x: 4, y: 4 } );
			const hovered = await lookIn( states.hover );
			assert.equal(
				hovered.color,
				live( selector ).color,
				`${selector}: a later page rule of equal weight still wins over the hover rule`
			);
			assert.equal(
				hovered.background,
				live( selector ).background,
				`${selector}: the hover rule still applies where nothing overrides it`
			);
		}

		const card = await captureAt( "#card", { x: 4, y: 4 } );
		const cardHover = await lookIn( card.states.hover );
		assert.equal(
			cardHover.labelColor,
			live( "#card" ).labelColor,
			"a label that turns the parent's color on hover keeps its hover rule"
		);
		assert.equal(
			cardHover.beforeOpacity,
			live( "#card" ).beforeOpacity,
			"a ::before that changes with its element keeps its own rule"
		);
		assert.equal(
			cardHover.afterContent,
			live( "#card" ).afterContent,
			"a ::after that goes away on hover goes away in the capture"
		);

		const progress = await captureAt( "#progress", { x: 2, y: 2 } );
		assert.equal(
			( await lookIn( progress.states.hover ) ).fillWidth,
			live( "#progress" ).fillWidth,
			"an inner bar grows on hover"
		);

		const mover = await captureAt( "#mover", "center" );
		assert.equal(
			( await lookIn( mover.states.hover ) ).iconOffset,
			live( "#mover" ).iconOffset,
			"an icon moved by a margin on hover moves in the capture"
		);

		const pair = await captureAt( "#pair", "center" );
		const pairHover = await lookIn( pair.states.hover );
		assert.deepEqual(
			[ pairHover.firstTransform, pairHover.secondTransform ],
			[ live( "#pair" ).firstTransform, live( "#pair" ).secondTransform ],
			"two look-alike parts that differ on hover keep apart"
		);

		const tipped = await captureAt( "#tipped", { x: 4, y: 4 } );
		const tipHover = await lookIn( tipped.states.hover );
		const tipDefault = await lookIn( tipped.states.default );
		assert.equal( tipDefault.tipDisplay, "none", "a tooltip stays hidden by default" );
		assert.equal( tipHover.tipDisplay, "block", "and shows on hover" );
		assert.equal(
			tipHover.tipBackground,
			"rgb(17, 24, 39)",
			"with the look it has on the page"
		);
		assert.equal( tipHover.tipEmphasis, "rgb(250, 204, 21)", "down to its children" );

		const selectorsBefore = await page.evaluate<string[]>( selectorTexts );
		const negated = await captureAt( "#neg", "center" );
		assert.deepEqual(
			await page.evaluate<string[]>( selectorTexts ),
			selectorsBefore,
			"every page rule keeps its selector after a capture that forced a negated state"
		);
		assert.ok( negated.states.hover, "a :not(:hover) rule gets a Hover tile" );
		assert.equal(
			( await lookIn( negated.states.hover ) ).color,
			live( "#neg" ).color,
			"which drops the look the page only has while not hovered"
		);
		assert.equal(
			( await lookIn( negated.states.default ) ).color,
			negDefault.color,
			"and the default keeps it"
		);

		const hinted = await captureAt( "#hinted", { x: 4, y: 4 } );
		const hintHover = await lookIn( hinted.states.hover );
		assert.equal(
			( await lookIn( hinted.states.default ) ).tipDisplay,
			"none",
			"a hint stays hidden by default"
		);
		assert.equal(
			hintHover.tipBackground,
			live( "#hinted" ).tipBackground,
			"a hidden part keeps the look it only has inside the state"
		);
		assert.deepEqual(
			[ hintHover.nestedDisplay, hintHover.nestedColor ],
			[ live( "#hinted" ).nestedDisplay, live( "#hinted" ).nestedColor ],
			"a part hidden inside it until the state shows with its own look"
		);

		const toolbar = await captureAt( "#toolbar", { x: 2, y: 2 } );
		const toolbarLook = await lookIn( toolbar.states.default );
		assert.deepEqual(
			[ toolbarLook.partColor, toolbarLook.partBefore ],
			[ toolbarLive.partColor, toolbarLive.partBefore ],
			"a disabled part's ::before keeps its disabled look"
		);
		assert.match(
			toolbar.css,
			/&:disabled::before \{/,
			"the CSS has a disabled ::before rule"
		);

		const plain = await captureAt( "#plain", "center" );
		assert.ok(
			plain.states.focus,
			"a button relying on the browser's focus ring has a Focus tile"
		);
		assert.equal(
			( await lookIn( plain.states.focus ) ).outlineStyle,
			"auto",
			"which draws the browser's ring"
		);
		assert.doesNotMatch(
			plain.css,
			/outline/,
			"the exported CSS leaves the ring to the browser"
		);

		const unringed = await captureAt( "#unringed", "center" );
		assert.equal( unringed.states.focus, undefined, "a suppressed ring has no Focus tile" );
		assert.match( unringed.css, /outline: none;/, "and the export keeps it suppressed" );

		const ringed = await captureAt( "#ringed", "center" );
		const ringedFocus = await lookIn( ringed.states.focus );
		assert.equal( ringedFocus.outlineStyle, "solid", "an authored focus ring is captured" );
		assert.equal( ringedFocus.outlineColor, "rgb(220, 38, 38)", "with its color" );

		const chip = await captureAt( "#chip", "center" );
		assert.equal( chip.variants.length, 2, "chips that differ only inside are two variants" );
		const variantLooks = await Promise.all( chip.variants.map( lookIn ) );
		assert.ok(
			variantLooks.some( ( look ) => look.iconColor === "rgb(220, 38, 38)" ),
			"one variant has the red icon"
		);
		assert.ok(
			variantLooks.some( ( look ) => look.labelWeight === "700" ),
			"one variant has the bold label"
		);

		const row = await captureAt( "#row", { x: 2, y: 2 } );
		assert.equal(
			row.variants.length,
			0,
			"rows that only share a disabled part are not variants of each other"
		);

		await page.mouse.move( 5, 5 );
		const quoteBox = await page.locator( "#quote" ).boundingBox();
		const wordBox = await page.locator( "#quote span" ).first().boundingBox();
		if ( !quoteBox || !wordBox ) throw new Error( "No quote" );
		const previous = await defaultDocument();
		await inPanel( `panel.querySelector( ".toast" ).textContent = "";` );
		await ensureCaptureMode();
		const wordX = wordBox.x + wordBox.width / 2;
		const wordY = wordBox.y + wordBox.height / 2;
		await page.mouse.move( wordX, wordY, { steps: 3 } );
		await page.waitForTimeout( 300 );
		await page.keyboard.press( "ArrowUp" );
		await page.waitForTimeout( 350 );
		await page.mouse.click( wordX, wordY );
		const quote = await captured( previous );
		const quoteLook = await lookIn( quote.states.default );
		assert.deepEqual(
			[ quoteLook.width, quoteLook.height ],
			[ Math.round( quoteBox.width ), Math.round( quoteBox.height ) ],
			"the parent picked with ArrowUp is captured although the words under the pointer were replaced"
		);

		assert.deepEqual(
			await page.evaluate( `( {
				sheets: document.adoptedStyleSheets.length,
				shadowSheets: document.querySelector( "#hosted" ).shadowRoot.adoptedStyleSheets.length,
				styled: [ ...document.body.querySelectorAll( "[style]:not(style-tools)" ) ].map( ( element ) => element.id || element.className )
			} )` ),
			{ sheets: 0, shadowSheets: 0, styled: [] },
			"capturing leaves no adopted sheets or style attributes on the page"
		);
	},
	"capture-states.html",
	180_000
);
