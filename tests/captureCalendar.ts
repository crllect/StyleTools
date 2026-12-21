import assert from "node:assert/strict";
import type { Page } from "playwright";
import { runTest } from "./harness.ts";

type CalendarLook = {
	title: string;
	selected: string[];
	classes: string[];
	backgrounds: string[];
	colors: string[];
	heights: number[];
	pseudo: string[];
};

const lookScript = `
	const read = ( index ) => {
		const calendar = document.querySelectorAll( "section" )[index];
		const days = [ ...calendar.querySelectorAll( "button" ) ].filter( ( button ) =>
			/^\\d+$/.test( button.textContent.trim() )
		);
		const selected = days.filter( ( day ) => day.getAttribute( "aria-selected" ) === "true" );
		return {
			title: calendar.querySelector( "span" ).textContent.trim(),
			selected: selected.map( ( day ) => day.textContent.trim() ),
			classes: selected.map( ( day ) => day.className ),
			backgrounds: selected.map( ( day ) => getComputedStyle( day ).backgroundColor ),
			colors: selected.map( ( day ) => getComputedStyle( day ).color ),
			heights: selected.map( ( day ) => Math.round( day.getBoundingClientRect().height ) ),
			pseudo: selected.map( ( day ) => getComputedStyle( day, "::before" ).content )
		};
	};
	return [ read( 0 ), read( 1 ) ];
`;

const readCalendars = ( target: Page ) =>
	target.evaluate<CalendarLook[]>( `( () => { ${lookScript} } )()` );

const clickDay = async ( target: Page, calendarIndex: number, date: number, wait: number ) => {
	await target
		.locator( "section" )
		.nth( calendarIndex )
		.getByRole( "button", { name: String( date ), exact: true } )
		.click();
	await target.waitForTimeout( wait );
};

await runTest(
	"captureCalendar",
	async ( { page, settle, inPanel, openStyleTools, worker } ) => {
		await worker.evaluate( `chrome.storage.local.get( "preferences" ).then( ( stored ) =>
			chrome.storage.local.set( { preferences: { ...stored.preferences, copiesJavaScript: true } } )
		)` );
		const styleTools = await openStyleTools();
		const root = await page.locator( ".calendars" ).boundingBox();
		if ( !root ) throw new Error( "No calendars" );
		await page.keyboard.press( "c" );
		await settle();
		await page.mouse.move( root.x + 4, root.y + 4, { steps: 3 } );
		await page.waitForTimeout( 300 );
		await page.mouse.click( root.x + 4, root.y + 4 );
		await inPanel( `
			await waitFor( () => /Recording interaction/.test( panel.querySelector( ".toast" ).textContent ), 15000 );
		` );

		await clickDay( page, 0, 10, 700 );
		await clickDay( page, 1, 15, 700 );
		const liveLooks = await readCalendars( page );
		assert.deepEqual(
			liveLooks.map( ( { selected } ) => selected ),
			[ [ "10" ], [ "15" ] ]
		);

		await page.mouse.move( 1, 1 );
		await page.keyboard.press( "c" );
		const toast = await inPanel<string>( `
			for ( let attempt = 0; attempt < 300; attempt++ ) {
				const text = panel.querySelector( ".toast" ).textContent;
				if ( /Recorded \\d+ states|No interaction|couldn't/.test( text ) ) return text;
				await new Promise( ( resolve ) => setTimeout( resolve, 50 ) );
			}
			return panel.querySelector( ".toast" ).textContent;
		` );
		assert.match( toast, /Recorded \d+ states/, "the clicks become states" );

		await styleTools.view( "Components" );
		const code = await styleTools<{
			optimizedJs: boolean;
			js: string;
			css: string;
			html: string;
		}>( `
			const optimizedJs = Boolean( document.querySelector( '.components pre[aria-label="JS code"]' ) );
			[ ...document.querySelectorAll( "label.check" ) ]
				.find( ( label ) => label.textContent.includes( "Optimize" ) )
				.querySelector( "input" )
				.click();
			const js = await waitFor( () => document.querySelector( '.components pre[aria-label="JS code"]' ) );
			return {
				optimizedJs,
				js: js.textContent,
				css: document.querySelector( '.components pre[aria-label="CSS code"]' ).textContent,
				html: document.querySelector( '.components pre[aria-label="HTML code"]' ).textContent
			};
		` );
		assert.equal( code.optimizedJs, false, "the optimized version never carries JS" );
		assert.match( code.js, /"\.calendars"/, "the script targets the captured root" );
		assert.match( code.js, /addEventListener/ );
		assert.match( code.js, /"data-step"/, "the script marks what each step changed" );
		assert.match( code.css, /\[data-step="\d+"\]/, "style changes become step rules" );
		assert.ok(
			!/classList\.toggle/.test( code.js ),
			"the script is generated, not the page's"
		);

		const rendered =
			`<!doctype html><style>body { margin: 0; padding: 48px; }\n${code.css}</style>${code.html}<script>${code.js}</script>`;
		const captured = await page.context().newPage();
		await captured.setViewportSize( { width: 1200, height: 800 } );
		await captured.setContent( rendered );
		assert.deepEqual(
			( await readCalendars( captured ) ).map( ( { selected } ) => selected ),
			[ [], [] ],
			"the captured calendars start with no selected day"
		);
		await clickDay( captured, 0, 10, 120 );
		assert.deepEqual(
			( await readCalendars( captured ) ).map( ( { selected } ) => selected ),
			[ [ "10" ], [] ],
			"the first captured calendar selects its day"
		);
		await clickDay( captured, 1, 15, 120 );
		const afterBoth = await readCalendars( captured );
		assert.deepEqual(
			afterBoth.map( ( { selected } ) => selected ),
			[ [ "10" ], [ "15" ] ],
			"clicking the second calendar doesn't reset the first"
		);
		for ( const index of [ 0, 1 ] ) {
			const shown = afterBoth[index];
			const live = liveLooks[index];
			if ( !shown || !live ) throw new Error( `No look ${index}` );
			assert.equal( shown.title, live.title );
			assert.ok( shown.classes.every( ( name ) => name.length > 0 ) );
			assert.deepEqual(
				shown.backgrounds,
				live.backgrounds,
				"the selected day keeps its live background"
			);
			assert.deepEqual(
				shown.colors,
				live.colors,
				"the selected day keeps its live text color"
			);
			assert.deepEqual( shown.heights, live.heights, "the selected day keeps its live size" );
			assert.deepEqual(
				shown.pseudo,
				live.pseudo,
				"the selected day's pseudo-element appears"
			);
		}
		await captured.close();

		const reversed = await page.context().newPage();
		await reversed.setViewportSize( { width: 1200, height: 800 } );
		await reversed.setContent( rendered );
		await clickDay( reversed, 1, 15, 120 );
		assert.deepEqual(
			( await readCalendars( reversed ) ).map( ( { selected } ) => selected ),
			[ [], [ "15" ] ],
			"the second calendar works on its own from the start"
		);
		await clickDay( reversed, 0, 10, 120 );
		assert.deepEqual(
			( await readCalendars( reversed ) ).map( ( { selected } ) => selected ),
			[ [ "10" ], [ "15" ] ],
			"the first calendar doesn't reset the second"
		);
		await reversed.close();
	},
	"capture-calendar.html",
	120_000
);
