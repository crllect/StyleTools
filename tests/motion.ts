import assert from "node:assert/strict";
import { runTest, scrubRowScript } from "./harness.ts";

const elapsedOnPageClock = `( async () => {
	const start = performance.now();
	await new Promise( ( resolve ) => setTimeout( resolve, 500 ) );
	return performance.now() - start;
} )()`;

const elapsedBetweenFrames = `new Promise( ( resolve ) =>
	requestAnimationFrame( ( first ) =>
		setTimeout( () => requestAnimationFrame( ( second ) => resolve( second - first ) ), 500 )
	)
)`;

const addShadowMotion = `( () => {
	const css = "@keyframes shadowSpin { to { transform: rotate(360deg); } } span { display: inline-block; width: 10px; height: 10px; background: #2563eb; animation: shadowSpin 2s linear infinite; }";
	const fill = ( root, name ) => {
		const style = document.createElement( "style" );
		style.textContent = css;
		const span = document.createElement( "span" );
		span.className = name;
		root.append( style, span );
		span.animate( [ { opacity: 1 }, { opacity: 0.5 } ], { id: "shadowWave", duration: 3000, iterations: Infinity } );
	};
	const rootIn = ( parent, mode ) => {
		const host = document.createElement( "div" );
		parent.append( host );
		return host.attachShadow( { mode } );
	};
	const openRoot = rootIn( document.body, "open" );
	const closedRoot = rootIn( document.body, "closed" );
	const nestedRoot = rootIn( openRoot, "open" );
	fill( openRoot, "inOpen" );
	fill( closedRoot, "inClosed" );
	fill( nestedRoot, "inNested" );
	const roots = [ openRoot, closedRoot, nestedRoot ];
	window.shadowAnimations = () => [ ...new Set( roots.flatMap( ( root ) => root.getAnimations() ) ) ];
} )()`;

const shadowTimes = "window.shadowAnimations().map( ( animation ) => animation.currentTime )";

const animationNamed = ( name: string ) =>
	`document.getAnimations().find( ( animation ) => animation.animationName === "${name}" )`;

await runTest( "motion", async ( session ) => {
	const { page, settle, openStyleTools } = session;
	const styleTools = await openStyleTools();
	const text = async () => {
		await page.waitForTimeout( 300 );
		return styleTools.text();
	};
	const click = async ( selector: string, label: string ) => {
		await styleTools(
			`( await waitFor( () => byText( ${JSON.stringify( selector )}, ${
				JSON.stringify( label )
			} ) ) ).click();`
		);
		await settle();
	};
	const rates = () =>
		page.evaluate<number[]>(
			"document.getAnimations().map( ( animation ) => animation.playbackRate )"
		);
	const timeOf = ( name: string ) =>
		page.evaluate<number>( `${animationNamed( name )}.currentTime` );
	const slowed = ( elapsed: number ) => elapsed > 30 && elapsed < 80;
	const scrub = async ( name: string, position: number ) => {
		await styleTools( scrubRowScript( name, position ) );
	};

	await styleTools.view( "Motion" );
	await styleTools( `await waitFor( () => /div\\.spinner/.test( document.body.innerText ) );` );
	assert.match( await text(), /spin CSS animation - div\.spinner - 2\.00 s/ );
	assert.match( await text(), /pulse Web Animation - div#pulse - 1\.50 s/ );
	assert.match( await text(), /audio#sound Audio/ );

	const spinBefore = await timeOf( "spin" );
	await click( ".miniButton", "0.1×" );
	assert.deepEqual( await rates(), [ 0.1, 0.1, 0.1 ] );
	assert.equal(
		await page.evaluate<number>( "document.getElementById( 'sound' ).playbackRate" ),
		0.1
	);
	const spinAfter = await timeOf( "spin" );
	assert.ok(
		spinAfter >= spinBefore && spinAfter - spinBefore < 700,
		"rate change does not jump"
	);

	assert.ok(
		slowed( await page.evaluate<number>( elapsedOnPageClock ) ),
		"performance.now is slowed"
	);
	assert.ok(
		slowed( await page.evaluate<number>( elapsedBetweenFrames ) ),
		"frame timestamps are slowed"
	);
	assert.match( await page.evaluate<string>( "String( Date.now )" ), /native code/ );

	await page.evaluate(
		"document.querySelector( '.heading' ).animate( [ { opacity: 0.5 } ], 5000 )"
	);
	await settle();
	assert.deepEqual( await rates(), [ 0.1, 0.1, 0.1, 0.1 ] );

	await page.evaluate( addShadowMotion );
	await styleTools(
		`await waitFor( () => /span\\.inNested/.test( document.body.innerText ), 5000 );`
	);
	const shadowText = await text();
	for ( const target of [ "inOpen", "inClosed", "inNested" ] ) {
		assert.match(
			shadowText,
			new RegExp( `shadowSpin CSS animation - span\\.${target} - 2\\.00 s` ),
			`a CSS animation in a shadow root is listed (${target})`
		);
		assert.match(
			shadowText,
			new RegExp( `shadowWave Web Animation - span\\.${target} - 3\\.00 s` ),
			`a Web Animation in a shadow root is listed (${target})`
		);
	}
	await page.waitForFunction(
		"window.shadowAnimations().length === 6 && window.shadowAnimations().every( ( animation ) => animation.playbackRate === 0.1 )"
	);

	await page.keyboard.press( " " );
	await settle();
	const pausedAt = await timeOf( "spin" );
	const shadowPaused = await page.evaluate<number[]>( shadowTimes );
	await page.waitForTimeout( 400 );
	assert.deepEqual(
		await page.evaluate<number[]>( shadowTimes ),
		shadowPaused,
		"Pause holds motion inside shadow roots"
	);
	const framesWhenPaused = await page.evaluate<number>( "window.frameCount" );
	await settle();
	assert.equal( await timeOf( "spin" ), pausedAt );
	assert.equal(
		await page.evaluate<number>( "window.frameCount" ),
		framesWhenPaused,
		"page frames are held"
	);

	await styleTools(
		`document.querySelector( "[aria-label='Step forward one frame']" ).click();`
	);
	await settle();
	assert.ok( Math.abs( await timeOf( "spin" ) - pausedAt - 1000 / 60 ) < 0.01 );
	const shadowStepped = await page.evaluate<number[]>( shadowTimes );
	shadowStepped.forEach( ( time, index ) =>
		assert.ok(
			Math.abs( time - ( shadowPaused[index] ?? 0 ) - 1000 / 60 ) < 0.01,
			`a step moves shadow root motion one frame (${time} from ${shadowPaused[index]})`
		)
	);
	assert.equal(
		await page.evaluate<number>( "window.frameCount" ),
		framesWhenPaused + 1,
		"one page frame ran"
	);

	await styleTools( `
		const input = await waitFor( () => document.querySelector( 'input[aria-label="Exact speed"]' ) );
		input.value = "0.37";
		input.dispatchEvent( new Event( "change", { bubbles: true } ) );
	` );
	await settle();
	assert.equal(
		await styleTools<number>( `
			const snapshot = await chrome.runtime.sendMessage( { type: "motionSnapshot", tabId: chrome.devtools.inspectedWindow.tabId, scope: "page" } );
			return snapshot.rate;
		` ),
		0.37,
		"any speed can be typed in"
	);
	await page.keyboard.press( " " );
	await settle();
	await click( ".miniButton", "1×" );
	await scrub( "slide", 0.25 );
	const scrubbedTime = await timeOf( "slide" );
	assert.ok(
		( scrubbedTime % 4000 ) >= 999 && ( scrubbedTime % 4000 ) < 1400,
		`slide jumps to a quarter (${scrubbedTime})`
	);
	assert.deepEqual( await rates(), [ 1, 1, 1, 1 ], "scrubbing one row leaves the page playing" );
	await settle();
	assert.ok( await timeOf( "slide" ) > scrubbedTime, "and the row plays on from there" );

	await styleTools(
		`( await waitFor( () => [ ...document.querySelectorAll( ".timelineName" ) ].find( ( row ) => row.firstElementChild?.textContent === "spin" ) ) ).click();`
	);
	await settle();
	assert.match( await text(), /ease-in-out/ );
	const keyframes = await styleTools<string>(
		`return ( await waitFor( () => document.querySelector( "[aria-label='Selected animation'] pre" ) ) ).textContent;`
	);
	assert.match(
		keyframes,
		/@keyframes spin \{\n\t0% \{ transform: none; \}\n\t100% \{ transform: rotate\(360deg\); \}\n\}/
	);
	await page.screenshot( { path: "artifacts/motion.png" } );

	await click( ".miniButton", "0.1×" );
	assert.ok(
		slowed( await page.evaluate<number>( "window.elapsedOnSavedNow()" ) ),
		"a clock the page saved before StyleTools opened is slowed, because the hooks load first"
	);
	assert.ok(
		slowed( await page.evaluate<number>( "window.elapsedOnSavedClocks()" ) ),
		"saved frame callbacks are slowed without a reload"
	);

	await styleTools.view( "Home" );
	await click( "[aria-label='This page'] button", "Reset" );
	assert.deepEqual( await rates(), [ 1, 1, 1, 1 ] );
	assert.ok( await page.evaluate<number>( elapsedOnPageClock ) > 450 );
	assert.match( await page.evaluate<string>( "String( performance.now )" ), /native code/ );
} );
