import assert from "node:assert/strict";
import { runTest } from "./harness.ts";

type ItemBox = {
	count: number;
	listHeight: number;
	third: { top: number; height: number } | null;
};

const visibleItemsScript = `
	const list = document.querySelector( "ul" );
	const listTop = list.getBoundingClientRect().top;
	const items = [ ...list.children ].filter( ( item ) => item.getClientRects().length > 0 );
	const third = items[2]?.getBoundingClientRect();
	return {
		count: items.length,
		listHeight: Math.round( list.getBoundingClientRect().height ),
		third: third ? { top: Math.round( third.top - listTop ), height: Math.round( third.height ) } : null
	};
`;

await runTest(
	"captureLifetimes",
	async ( { page, settle, inPanel, openStyleTools, worker } ) => {
		await worker.evaluate( `chrome.storage.local.get( "preferences" ).then( ( stored ) =>
			chrome.storage.local.set( { preferences: { ...stored.preferences, copiesJavaScript: true } } )
		)` );
		const styleTools = await openStyleTools();
		const capturePhase = ( from: number, to: number ) =>
			page.waitForFunction(
				`( () => { const phase = window.cyclePhase(); return phase >= ${from} && phase < ${to}; } )()`
			);
		const drawerBox = async () => {
			const box = await page.locator( ".drawer" ).boundingBox();
			if ( !box ) throw new Error( "No drawer" );
			return box;
		};
		const list = await page.locator( ".list" ).boundingBox();
		if ( !list ) throw new Error( "No list" );
		await page.keyboard.press( "c" );
		await settle();
		await page.mouse.move( list.x + 6, list.y + 6, { steps: 3 } );
		await capturePhase( 600, 700 );
		await page.waitForTimeout( 300 );
		await page.mouse.click( list.x + 6, list.y + 6 );
		const toast = await inPanel<string>( `
			for ( let attempt = 0; attempt < 600; attempt++ ) {
				const text = panel.querySelector( ".toast" ).textContent;
				if ( /Captured|couldn't/.test( text ) ) return text;
				await new Promise( ( resolve ) => setTimeout( resolve, 50 ) );
			}
			return panel.querySelector( ".toast" ).textContent;
		` );
		assert.match( toast, /with a 1\.[1-3]s loop/, "an item that comes and goes still loops" );
		await inPanel( `
			await waitFor( () => /Recording interaction|Recorded \\d+ states/.test( panel.querySelector( ".toast" ).textContent ), 15000 );
		` );
		await page.keyboard.press( "c" );
		await inPanel( `
			await waitFor( () => /No interaction recorded|Recorded \\d+ states/.test( panel.querySelector( ".toast" ).textContent ), 15000 );
		` );

		await styleTools.view( "Components" );
		const code = await styleTools<{ css: string; html: string }>( `
			await waitFor( () => document.querySelector( '.components pre[aria-label="CSS code"]' ) );
			return {
				css: document.querySelector( '.components pre[aria-label="CSS code"]' ).textContent,
				html: document.querySelector( '.components pre[aria-label="HTML code"]' ).textContent
			};
		` );
		assert.match( code.html, /Three/, "the added item is in the markup" );
		assert.match(
			code.css,
			/display: none;\s*animation-timing-function: step-end;/,
			"the item is hidden outside its life with stepped keyframes"
		);
		assert.match( code.css, /display: list-item;\s*animation-timing-function: step-end;/ );

		const live: ItemBox[] = [];
		for ( let sample = 0; sample < 24; sample++ ) {
			live.push( await page.evaluate<ItemBox>( `( () => { ${visibleItemsScript} } )()` ) );
			await page.waitForTimeout( 50 );
		}
		const liveThird = live.find( ( { third } ) => third )?.third;
		assert.ok( liveThird, "the live list shows the third item at some point" );

		const captured = await page.context().newPage();
		await captured.setContent(
			`<!doctype html><style>body { margin: 40px; }\n${code.css}</style>${code.html}`
		);
		const seek = ( time: number ) =>
			captured.evaluate<ItemBox>( `( () => {
				document.getAnimations().forEach( ( animation ) => {
					animation.pause();
					animation.currentTime = ${time};
				} );
				${visibleItemsScript}
			} )()` );
		const duration = await captured.evaluate<number>(
			"Math.max( ...document.getAnimations().map( ( animation ) => animation.effect.getComputedTiming().duration ) )"
		);
		const samples: ItemBox[] = [];
		for ( let time = 0; time < duration; time += duration / 60 ) {
			samples.push( await seek( time ) );
		}
		const shownShare = samples.filter( ( { count } ) => count === 3 ).length / samples.length;
		assert.ok(
			Math.abs( shownShare - 0.5 ) < 0.1,
			`the third item shows for half of the loop like the live list, not ${shownShare}`
		);
		assert.ok( samples.every( ( { count } ) => count === 2 || count === 3 ) );
		const shown = samples.find( ( { third } ) => third )?.third;
		assert.ok( shown );
		assert.ok( Math.abs( shown.top - liveThird.top ) <= 1, "the item sits where it sat live" );
		assert.ok( Math.abs( shown.height - liveThird.height ) <= 1 );
		assert.doesNotMatch(
			code.css,
			/list-(height|width)-\d/,
			"the list only grows because the item appears, so it gets no size keyframes"
		);
		for ( const count of [ 2, 3 ] ) {
			const liveHeight = live.find( ( box ) => box.count === count )?.listHeight;
			const replayHeight = samples.find( ( box ) => box.count === count )?.listHeight;
			assert.ok(
				liveHeight !== undefined
					&& replayHeight !== undefined
					&& Math.abs( liveHeight - replayHeight ) <= 1,
				`with ${count} items the replayed list is as tall as the live one: ${replayHeight} vs ${liveHeight}`
			);
		}
		await captured.close();

		await styleTools( `
			await waitFor( () => {
				const save = [ ...document.querySelectorAll( ".miniButton" ) ].find( ( element ) => element.textContent.trim() === "Save to Library" );
				return save && !save.disabled;
			}, 60_000 );
		` );
		await capturePhase( 950, 1050 );
		await inPanel( `panel.querySelector( ".toast" ).textContent = "";` );
		const isCapturing = await styleTools<boolean>(
			`return document.querySelector( "[aria-label='Tools'] button[aria-label='Capture']" )?.getAttribute( "aria-pressed" ) === "true";`
		);
		if ( !isCapturing ) await page.keyboard.press( "c" );
		await settle();
		const drawer = await drawerBox();
		await page.mouse.move( drawer.x + 6, drawer.y + 6, { steps: 3 } );
		await page.waitForTimeout( 300 );
		const clicked = await drawerBox();
		await page.mouse.move( clicked.x + 6, clicked.y + 6 );
		await page.mouse.click( clicked.x + 6, clicked.y + 6 );
		assert.match(
			await inPanel<string>( `
				for ( let attempt = 0; attempt < 1200; attempt++ ) {
					const text = panel.querySelector( ".toast" ).textContent;
					if ( /Captured|couldn't/.test( text ) ) return text;
					await new Promise( ( resolve ) => setTimeout( resolve, 50 ) );
				}
				return panel.querySelector( ".toast" ).textContent;
			` ),
			/Captured/
		);
		await inPanel( `
			await waitFor( () => /Recording interaction|Recorded \\d+ states/.test( panel.querySelector( ".toast" ).textContent ), 15000 );
		` );
		await page.keyboard.press( "c" );
		await inPanel( `
			await waitFor( () => /No interaction recorded|Recorded \\d+ states/.test( panel.querySelector( ".toast" ).textContent ), 15000 );
		` );
		const drawerCss = await styleTools<string>( `
			await waitFor( () => /drawer/.test( document.querySelector( '.components pre[aria-label="CSS code"]' )?.textContent ?? "" ), 8000 );
			return document.querySelector( '.components pre[aria-label="CSS code"]' ).textContent;
		` );
		assert.match(
			drawerCss,
			/drawer-height-\d/,
			"a parent whose height transitions on its own keeps its height keyframes"
		);
	},
	"capture-lifetimes.html",
	120_000
);
