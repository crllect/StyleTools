import assert from "node:assert/strict";
import { runTest } from "./harness.ts";

type Reading = { pupil: { x: number; y: number }; arrow: number };

const readingScript = `
	const pupil = [ ...document.querySelectorAll( "div" ) ].find( ( element ) => element.offsetWidth === 20 && element.offsetHeight === 20 );
	const arrow = [ ...document.querySelectorAll( "div" ) ].find( ( element ) => element.offsetHeight === 56 && element.offsetWidth === 12 );
	const [ x = "0", y = "0" ] = ( getComputedStyle( pupil ).translate === "none" ? "0px 0px" : getComputedStyle( pupil ).translate ).split( " " );
	const rotate = getComputedStyle( arrow ).rotate;
	return {
		pupil: { x: parseFloat( x ), y: parseFloat( y ) },
		arrow: rotate === "none" ? 0 : parseFloat( rotate )
	};
`;

const centersScript = `
	const eye = [ ...document.querySelectorAll( "div" ) ].find( ( element ) => element.offsetWidth === 64 );
	const arrow = [ ...document.querySelectorAll( "div" ) ].find( ( element ) => element.offsetWidth === 12 );
	const centerOf = ( element ) => {
		const box = element.getBoundingClientRect();
		return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
	};
	return { eye: centerOf( eye ), arrow: centerOf( arrow ) };
`;

const angleDifference = ( a: number, b: number ) =>
	Math.abs( ( ( ( a - b ) % 360 ) + 540 ) % 360 - 180 );

await runTest(
	"capturePointer",
	async ( { page, settle, inPanel, openStyleTools, worker } ) => {
		await worker.evaluate( `chrome.storage.local.get( "preferences" ).then( ( stored ) =>
			chrome.storage.local.set( { preferences: { ...stored.preferences, copiesJavaScript: true } } )
		)` );
		const styleTools = await openStyleTools();
		const face = await page.locator( ".face" ).boundingBox();
		if ( !face ) throw new Error( "No face" );
		const start = { x: face.x + 6, y: face.y + 6 };
		await page.keyboard.press( "c" );
		await settle();
		await page.mouse.move( start.x, start.y, { steps: 3 } );
		await page.waitForTimeout( 300 );
		await page.mouse.click( start.x, start.y );
		const toastPromise = inPanel<string>( `
			for ( let attempt = 0; attempt < 700; attempt++ ) {
				const text = panel.querySelector( ".toast" ).textContent;
				if ( /Captured|couldn't/.test( text ) ) return text;
				await new Promise( ( resolve ) => setTimeout( resolve, 50 ) );
			}
			return panel.querySelector( ".toast" ).textContent;
		` );
		await page.waitForTimeout( 200 );
		const center = { x: face.x + face.width / 2, y: face.y + face.height / 2 };
		const startAngle = Math.atan2( start.y - center.y, start.x - center.x );
		const reach = Math.hypot( start.x - center.x, start.y - center.y );
		for ( let step = 1; step <= 90; step++ ) {
			const angle = startAngle + ( step / 90 ) * Math.PI * 2;
			const radius = reach * ( step % 30 < 15 ? 1.6 : 0.6 );
			await page.mouse.move(
				center.x + Math.cos( angle ) * radius,
				center.y + Math.sin( angle ) * radius
			);
			await page.waitForTimeout( 16 );
		}
		await page.mouse.move( start.x, start.y, { steps: 4 } );
		const toast = await toastPromise;
		assert.match( toast, /Captured/ );
		await inPanel( `
			await waitFor( () => /Recording interaction|Recorded \\d+ states/.test( panel.querySelector( ".toast" ).textContent ), 15000 );
		` );
		await page.keyboard.press( "c" );
		await inPanel( `
			await waitFor( () => /No interaction recorded|Recorded \\d+ states/.test( panel.querySelector( ".toast" ).textContent ), 15000 );
		` );

		await styleTools.view( "Components" );
		const optimized = await styleTools<{ css: string; hasJs: boolean }>( `
			const css = await waitFor( () => document.querySelector( '.components pre[aria-label="CSS code"]' ) );
			return {
				css: css.textContent,
				hasJs: Boolean( document.querySelector( '.components pre[aria-label="JS code"]' ) )
			};
		` );
		assert.equal( optimized.hasJs, false, "the optimized version has no script" );
		const raw = await styleTools<{ css: string; html: string; js: string }>( `
			[ ...document.querySelectorAll( "label.check" ) ]
				.find( ( label ) => label.textContent.includes( "Optimize" ) )
				.querySelector( "input" )
				.click();
			const js = await waitFor( () => document.querySelector( '.components pre[aria-label="JS code"]' ) );
			return {
				js: js.textContent,
				css: document.querySelector( '.components pre[aria-label="CSS code"]' ).textContent,
				html: document.querySelector( '.components pre[aria-label="HTML code"]' ).textContent
			};
		` );
		assert.match( raw.js, /pointermove/, "pointer motion becomes a script" );
		assert.match( raw.js, /requestAnimationFrame/ );
		for ( const css of [ optimized.css, raw.css ] ) {
			assert.ok(
				!/@keyframes [\w-]+-(translate|rotate)-\d+/.test( css ),
				"no keyframes for pointer-driven properties"
			);
		}

		const captured = await page.context().newPage();
		await captured.setViewportSize( { width: 1200, height: 800 } );
		await captured.setContent(
			`<!doctype html><style>body { margin: 0; padding: 200px; }\n${raw.css}</style>${raw.html}<script>${raw.js}</script>`
		);
		const liveCenters = await page.evaluate<
			{ eye: { x: number; y: number }; arrow: { x: number; y: number } }
		>(
			`( () => { ${centersScript} } )()`
		);
		const capturedCenters = await captured.evaluate<typeof liveCenters>(
			`( () => { ${centersScript} } )()`
		);
		const offsets = [ { x: 160, y: 0 }, { x: -20, y: -140 }, { x: 8, y: 6 }, {
			x: -150,
			y: 120
		} ];
		for ( const offset of offsets ) {
			await page.mouse.move( liveCenters.eye.x + offset.x, liveCenters.eye.y + offset.y );
			await page.waitForTimeout( 60 );
			const live = await page.evaluate<Reading>( `( () => { ${readingScript} } )()` );
			await captured.mouse.move(
				capturedCenters.eye.x + offset.x,
				capturedCenters.eye.y + offset.y
			);
			await captured.waitForTimeout( 60 );
			const remade = await captured.evaluate<Reading>( `( () => { ${readingScript} } )()` );
			assert.ok(
				Math.hypot( live.pupil.x - remade.pupil.x, live.pupil.y - remade.pupil.y ) <= 2,
				`the pupil follows like the live one: ${JSON.stringify( { live, remade } )}`
			);
			assert.ok(
				angleDifference( live.arrow, remade.arrow ) <= 3,
				`the arrow turns like the live one: ${JSON.stringify( { live, remade } )}`
			);
		}
		await captured.close();
	},
	"capture-pointer.html",
	120_000
);
