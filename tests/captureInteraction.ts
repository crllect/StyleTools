import assert from "node:assert/strict";
import type { Frame } from "playwright";
import { runTest } from "./harness.ts";

type Look = {
	expanded: string;
	listHeight: number;
	checked: string;
	knob: number;
	panel: string;
	selected: string;
};

const lookScript = `
	const button = [ ...document.querySelectorAll( "button" ) ].find( ( element ) => element.textContent.trim() === "Menu" );
	const list = [ ...document.querySelectorAll( "ul" ) ].find( ( element ) => element.textContent.includes( "Profile" ) );
	const toggle = document.querySelector( '[role="switch"]' );
	const knob = toggle?.firstElementChild;
	const panel = [ ...document.querySelectorAll( "p" ) ].find( ( element ) => /panel/.test( element.textContent ) );
	const selected = [ ...document.querySelectorAll( '[role="tab"]' ) ]
		.find( ( element ) => element.getAttribute( "aria-selected" ) === "true" );
	return {
		expanded: button?.getAttribute( "aria-expanded" ) ?? "",
		listHeight: list && list.getClientRects().length > 0 ? Math.round( list.getBoundingClientRect().height ) : 0,
		checked: toggle?.getAttribute( "aria-checked" ) ?? "",
		knob: toggle && knob ? Math.round( knob.getBoundingClientRect().left - toggle.getBoundingClientRect().left ) : -1,
		panel: panel?.textContent.trim() ?? "",
		selected: selected?.textContent.trim() ?? ""
	};
`;

await runTest(
	"captureInteraction",
	async ( { page, settle, inPanel, openStyleTools, worker, extensionOrigin } ) => {
		await worker.evaluate( `chrome.storage.local.get( "preferences" ).then( ( stored ) =>
			chrome.storage.local.set( { preferences: { ...stored.preferences, copiesJavaScript: true } } )
		)` );
		const styleTools = await openStyleTools();
		const widgets = await page.locator( ".widgets" ).boundingBox();
		if ( !widgets ) throw new Error( "No widgets" );
		await page.keyboard.press( "c" );
		await settle();
		await page.mouse.move( widgets.x + 4, widgets.y + 4, { steps: 3 } );
		await page.waitForTimeout( 300 );
		await page.mouse.click( widgets.x + 4, widgets.y + 4 );
		await inPanel( `
			await waitFor( () => /Recording interaction/.test( panel.querySelector( ".toast" ).textContent ), 15000 );
		` );

		const live = async () => page.evaluate<Look>( `( () => { ${lookScript} } )()` );
		const step = async ( locator: string ) => {
			await page.locator( locator ).click();
			await page.waitForTimeout( 700 );
		};
		const liveLooks: Record<string, Look> = { start: await live() };
		await step( ".menu-button" );
		liveLooks.menuOpen = await live();
		await step( ".menu-button" );
		await step( ".switch" );
		liveLooks.switchOn = await live();
		await step( ".switch" );
		await step( ".tab:nth-child(2)" );
		liveLooks.second = await live();
		await step( ".tab:nth-child(3)" );
		await step( ".tab:nth-child(1)" );
		await page.mouse.move( 1, 1 );
		await page.keyboard.press( "c" );
		const toast = await inPanel<string>( `
			for ( let attempt = 0; attempt < 200; attempt++ ) {
				const text = panel.querySelector( ".toast" ).textContent;
				if ( /Recorded \\d+ states|No interaction|couldn't/.test( text ) ) return text;
				await new Promise( ( resolve ) => setTimeout( resolve, 50 ) );
			}
			return panel.querySelector( ".toast" ).textContent;
		` );
		assert.match( toast, /Recorded \d+ states/, "the clicks become states" );
		assert.equal( liveLooks.menuOpen?.expanded, "true" );

		await styleTools.view( "Components" );
		const handlers = await styleTools<string>( `
			const window = await waitFor( () => document.querySelector( '[aria-label="Handlers"]' ), 8000 );
			return window.textContent;
		` );
		assert.match(
			handlers,
			/classList\.toggle\( "open" \)/,
			"the site's own handler is shown"
		);

		const code = await styleTools<{ optimizedJs: boolean; js: string; css: string }>( `
			const optimizedJs = Boolean( document.querySelector( '.components pre[aria-label="JS code"]' ) );
			[ ...document.querySelectorAll( "label.check" ) ]
				.find( ( label ) => label.textContent.includes( "Optimize" ) )
				.querySelector( "input" )
				.click();
			const js = await waitFor( () => document.querySelector( '.components pre[aria-label="JS code"]' ) );
			return {
				optimizedJs,
				js: js.textContent,
				css: document.querySelector( '.components pre[aria-label="CSS code"]' ).textContent
			};
		` );
		assert.equal( code.optimizedJs, false, "the optimized version never carries JS" );
		assert.match( code.js, /addEventListener/ );
		assert.match( code.js, /aria-expanded/ );
		assert.match( code.css, /\[data-step="\d+"\]/, "class changes become step rules" );
		assert.ok(
			!/classList\.toggle/.test( code.js ),
			"the script is generated, not the site's"
		);

		await styleTools( `
			const save = await waitFor( () => {
				const button = byText( "button", "Save to Library" );
				return button && !button.disabled ? button : null;
			}, 15000 );
			save.click();
			await waitFor( () => /Saved/.test( document.body.innerText ) );
		` );
		await settle();

		const gallery = await page.context().newPage();
		await gallery.goto( `${extensionOrigin}/gallery/gallery.html` );
		await gallery.waitForSelector( ".libraryItem" );
		await gallery
			.locator( ".libraryItem" )
			.first()
			.getByRole( "button", { name: "Open" } )
			.click();
		await gallery.waitForSelector( ".liveFrame" );
		await gallery.locator( "label.check", { hasText: "Optimize" } ).locator( "input" ).click();
		let preview: Frame | null = null;
		for ( let attempt = 0; attempt < 40 && !preview; attempt++ ) {
			for ( const frame of gallery.frames() ) {
				const hasMenu = frame.url().includes( "pages/interactive.html" )
					&& await frame.locator( "button", { hasText: "Menu" } ).count().catch( () => 0 )
						> 0;
				if ( hasMenu ) preview = frame;
			}
			if ( !preview ) await gallery.waitForTimeout( 150 );
		}
		if ( !preview ) throw new Error( "No scripted preview" );
		const shown = preview;
		const look = () => shown.evaluate<Look>( `( () => { ${lookScript} } )()` );
		const click = async ( text: string ) => {
			await shown.locator( "button", { hasText: text } ).first().click();
			await gallery.waitForTimeout( 150 );
		};
		const start = await look();
		assert.equal( start.expanded, liveLooks.start?.expanded );
		assert.equal( start.listHeight, 0, "the menu starts closed" );

		await click( "Menu" );
		const menuOpen = await look();
		assert.equal( menuOpen.expanded, "true" );
		assert.ok(
			Math.abs( menuOpen.listHeight - ( liveLooks.menuOpen?.listHeight ?? 0 ) ) <= 1,
			"the open menu has the live size"
		);
		await click( "Menu" );
		assert.equal( ( await look() ).listHeight, 0, "the menu button toggles" );

		await shown.locator( "[role=\"switch\"]" ).click();
		await gallery.waitForTimeout( 150 );
		const switchOn = await look();
		assert.equal( switchOn.checked, "true" );
		assert.ok(
			Math.abs( switchOn.knob - ( liveLooks.switchOn?.knob ?? -1 ) ) <= 1,
			"the knob slides"
		);

		await click( "Second" );
		const second = await look();
		assert.equal( second.panel, liveLooks.second?.panel );
		assert.equal( second.selected, "Second" );
		await click( "First" );
		assert.equal( ( await look() ).panel, "First panel" );
		await gallery.close();
	},
	"capture-interaction.html",
	120_000
);
