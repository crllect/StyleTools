import assert from "node:assert/strict";
import { runTest, scrubRowScript } from "./harness.ts";

type Positions = Record<"css" | "waapi" | "video" | "webgl" | "gsap", number>;

const clipMs = 4000;
const frameMs = 1000 / 60;
const readPositions = `( {
	css: document.getAnimations().find( ( animation ) => animation.animationName === "slide" ).currentTime,
	waapi: document.getAnimations().find( ( animation ) => animation.id === "waapi-slide" ).currentTime,
	video: document.getElementById( "clip" ).currentTime * 1000,
	webgl: window.glTime,
	gsap: window.tween.totalTime() * 1000
} )`;

const changeOf = ( key: keyof Positions, from: Positions, to: Positions ) => {
	const change = to[key] - from[key];
	return key === "video" ? ( ( change % clipMs ) + clipMs * 1.5 ) % clipMs - clipMs / 2 : change;
};

const assertChanges = (
	from: Positions,
	to: Positions,
	isExpected: ( change: number ) => boolean,
	message: string,
	keys = Object.keys( from ) as (keyof Positions)[]
) => {
	for ( const key of keys ) {
		const change = changeOf( key, from, to );
		assert.ok( isExpected( change ), `${message}: ${key} changed by ${change.toFixed( 2 )}ms` );
	}
};

const clockKeys: (keyof Positions)[] = [ "css", "waapi", "video", "gsap" ];

const near = ( expected: number, tolerance: number ) => ( change: number ) =>
	Math.abs( change - expected ) <= tolerance;

await runTest( "timeline", async ( { page, settle, inPanel, openStyleTools } ) => {
	const positions = () => page.evaluate<Positions>( readPositions );
	const inStyleTools = await openStyleTools();
	const click = async ( selector: string, text?: string ) => {
		await inStyleTools(
			text === undefined
				? `( await waitFor( () => document.querySelector( ${
					JSON.stringify( selector )
				} ) ) ).click();`
				: `( await waitFor( () => byText( ${JSON.stringify( selector )}, ${
					JSON.stringify( text )
				} ) ) ).click();`
		);
		await settle();
	};
	const setRange = async ( label: string, value: number ) => {
		await inStyleTools( `
			const input = await waitFor( () => document.querySelector( '[aria-label=${
			JSON.stringify( label )
		}]' ) );
			input.value = "${value}";
			input.dispatchEvent( new Event( "input", { bubbles: true } ) );
		` );
		await settle();
	};
	const sidePanelText = () =>
		inStyleTools<string>( `return document.body.innerText.replace( /\\s+/g, " " );` );
	const assertNormalFrameDelta = async ( message: string ) => {
		await page.waitForTimeout( 100 );
		const delta = await page.evaluate<number>( "window.lastFrameDelta" );
		assert.ok( Math.abs( delta - frameMs ) <= 0.5, `${message} (${delta.toFixed( 2 )}ms)` );
	};
	const resetLowestFrameDelta = () => page.evaluate( "window.lowestFrameDelta = Infinity" );
	const assertNoNegativeFrameDelta = async ( message: string ) => {
		const lowest = await page.evaluate<number>( "window.lowestFrameDelta" );
		assert.ok( lowest >= 0, `${message} (${lowest.toFixed( 2 )}ms)` );
	};

	await page.waitForFunction( `document.getElementById( "clip" ).currentTime > 0.2` );
	await click( ".viewTab", "Motion" );
	await inStyleTools( `await waitFor( () => /video#clip/.test( document.body.innerText ) );` );
	const listed = await sidePanelText();
	assert.match(
		listed,
		/slide CSS animation - div#css\.lane - 4\.00 s - loops/,
		"a CSS animation is listed"
	);
	assert.match(
		listed,
		/waapi-slide Web Animation - div#waapi\.lane - 3\.00 s - loops/,
		"a Web Animation"
	);
	assert.match( listed, /video#clip Video - video#clip - 4\.00 s - loops/, "and the video" );
	assert.equal(
		await page.evaluate<boolean>( "window.hasWebGl" ),
		true,
		"the fixture runs a WebGL loop"
	);

	await resetLowestFrameDelta();
	for ( const rate of [ "0.1×", "2×", "0.5×", "1×", "0.1×", "2×" ] ) {
		await click( ".miniButton", rate );
		await page.waitForTimeout( 150 );
	}
	await assertNoNegativeFrameDelta( "changing speed never hands loops a smaller timestamp" );

	const beforeSpeed = await positions();
	await click( ".miniButton", "0.5×" );
	const afterSpeed = await positions();
	assertChanges(
		beforeSpeed,
		afterSpeed,
		( change ) => change >= 0 && change < 500,
		"changing speed doesn't jump"
	);
	await page.waitForTimeout( 1000 );
	assertChanges( afterSpeed, await positions(), near( 500, 160 ), "0.5× runs at half speed" );

	await click( "[aria-label='Tools'] button[aria-label='Pause']" );
	const paused = await positions();
	await page.waitForTimeout( 400 );
	assert.deepEqual( await positions(), paused, "Pause holds every kind of motion" );

	await click( "[aria-label='Step forward one frame']" );
	const firstStep = await positions();
	await click( "[aria-label='Step forward one frame']" );
	const secondStep = await positions();
	assertChanges( firstStep, secondStep, near( frameMs, 1 ), "a step moves everything one frame" );
	await click( "[aria-label='Step back one frame']" );
	const stepBack = await positions();
	assertChanges( secondStep, stepBack, near( -frameMs, 1 ), "and back" );
	await assertNormalFrameDelta( "a step back hands loops a normal frame delta" );
	for ( let stepCount = 0; stepCount < 4; stepCount++ ) {
		await click( "[aria-label='Step back one frame']" );
		await assertNormalFrameDelta( "every step back hands loops a normal frame delta" );
	}
	const steppedBack = await positions();
	assertChanges( stepBack, steppedBack, near( -4 * frameMs, 2 ), "steps back add up" );

	await setRange( "Scrub everything", 500 );
	assertChanges(
		steppedBack,
		await positions(),
		near( 500, 1 ),
		"scrubbing moves everything together"
	);
	await setRange( "Scrub everything", -300 );
	const scrubbed = await positions();
	assertChanges( steppedBack, scrubbed, near( -300, 1 ), "in both directions" );
	assert.match( await sidePanelText(), /Scrub all -0\.30 s/ );
	await assertNormalFrameDelta( "scrubbing back hands loops a normal frame delta" );

	await page.waitForTimeout( 300 );
	assert.deepEqual( await positions(), scrubbed, "the scrubbed frame holds" );
	await click( ".miniButton", "1×" );
	await resetLowestFrameDelta();
	await click( "[aria-label='Tools'] button[aria-label='Pause']" );
	await page.waitForTimeout( 500 );
	assertChanges(
		scrubbed,
		await positions(),
		( change ) => change > 250 && change < 1000,
		"resuming continues from the scrubbed frame"
	);
	await assertNoNegativeFrameDelta( "resuming never hands loops a smaller timestamp" );

	await click( "label.check", "Date.now" );
	for ( const rate of [ "1×", "0.5×" ] ) {
		await click( ".miniButton", rate );
		await click( "[aria-label='Tools'] button[aria-label='Pause']" );
		const datesPaused = await positions();
		await page.waitForTimeout( 300 );
		assert.deepEqual(
			await positions(),
			datesPaused,
			`Pause holds GSAP with Date.now at ${rate}`
		);
		await setRange( "Scrub everything", 1500 );
		const datesForward = await positions();
		assertChanges(
			datesPaused,
			datesForward,
			near( 1500, 1 ),
			`with Date.now at ${rate}, a large scrub moves GSAP the full amount`,
			clockKeys
		);
		await setRange( "Scrub everything", -1500 );
		const datesBack = await positions();
		assertChanges( datesPaused, datesBack, near( -1500, 1 ), "and back", clockKeys );
		await click( "[aria-label='Step back one frame']" );
		const datesStepBack = await positions();
		assertChanges(
			datesBack,
			datesStepBack,
			near( -frameMs, 1 ),
			"a step back moves GSAP back"
		);
		await click( "[aria-label='Tools'] button[aria-label='Pause']" );
		const resumed = await positions();
		await page.waitForTimeout( 400 );
		const runningOn = await positions();
		const expected = rate === "1×" ? 400 : 200;
		const gsapChange = changeOf( "gsap", resumed, runningOn );
		assert.ok(
			Math.abs( gsapChange - expected ) <= 160,
			`GSAP resumes without a jump at ${rate} (${gsapChange.toFixed( 2 )}ms)`
		);
		const firstChange = changeOf( "gsap", datesStepBack, resumed );
		assert.ok(
			firstChange >= 0 && firstChange < 500,
			`GSAP continues from the stepped frame at ${rate} (${firstChange.toFixed( 2 )}ms)`
		);
	}
	await click( "label.check", "Date.now" );
	await click( ".miniButton", "1×" );

	const beforeRowScrub = await positions();
	await inStyleTools( scrubRowScript( "slide", 0.25 ) );
	const slide = await positions();
	assert.ok(
		( slide.css % 4000 ) >= 999 && ( slide.css % 4000 ) < 1400,
		`one row scrubs on its own (${slide.css})`
	);
	await settle();
	assert.ok(
		( await positions() ).waapi > beforeRowScrub.waapi,
		"while the rest of the page keeps playing"
	);

	await click( ".timelineName" );
	const detail = await inStyleTools<string>( `
		await waitFor( () => document.querySelector( "[aria-label='Selected animation']" ) );
		return document.querySelector( "[aria-label='Selected animation']" ).innerText;
	` );
	assert.match( detail, /slide/ );
	assert.match( detail, /linear/ );
	assert.match( detail, /@keyframes slide/ );
	assert.equal(
		await inStyleTools<number>(
			`return document.querySelector( ".easingLine" ).points.length;`
		),
		61,
		"the easing curve is drawn"
	);

	await page.evaluate( `
		const addLane = ( id, top, left ) => {
			const lane = document.createElement( "div" );
			lane.className = "lane";
			lane.id = id;
			lane.style.top = top + "px";
			lane.style.left = left + "px";
			document.body.append( lane );
			return lane;
		};
		window.secondTween = gsap.to( addLane( "tweenTwo", 330, 20 ), { x: 200, duration: 2, repeat: -1, ease: "none" } );
		const group = [ 0, 1, 2, 3, 4, 5 ].map( ( index ) => addLane( "loopBox" + index, 390, 20 + index * 50 ) );
		const solo = addLane( "soloBox", 450, 20 );
		window.loggedShifts = [];
		const moveGroup = ( time ) => {
			const shift = Math.round( ( time / 10 ) % 300 * 100 ) / 100;
			window.loggedShifts.push( shift );
			for ( const box of group ) box.style.transform = "translateX(" + shift + "px)";
			requestAnimationFrame( moveGroup );
		};
		const spinSolo = ( time ) => {
			solo.style.transform = "rotate(" + Math.round( time / 5 ) % 360 + "deg)";
			requestAnimationFrame( spinSolo );
		};
		requestAnimationFrame( moveGroup );
		requestAnimationFrame( spinSolo );
	` );
	const scriptRowsText = await inStyleTools<string>( `
		await waitFor( () => /div#loopBox0 \\+ 5 more/.test( document.body.innerText ) && /div#soloBox/.test( document.body.innerText ) && /div#tweenTwo/.test( document.body.innerText ), 5000 );
		return document.body.innerText.replace( /\\s+/g, " " );
	` );
	assert.match(
		scriptRowsText,
		/div#tween Script - x - 5\.00 s - loops/,
		"a GSAP tween is listed as its own row"
	);
	assert.match( scriptRowsText, /div#tweenTwo Script - x - 2\.00 s - loops/ );
	assert.match(
		scriptRowsText,
		/div#loopBox0 \+ 5 more Script - transform/,
		"one loop moving six boxes is one row"
	);
	assert.match(
		scriptRowsText,
		/div#soloBox Script - transform/,
		"a second loop is its own row"
	);
	assert.doesNotMatch(
		scriptRowsText,
		/div#loopBox[1-5] /,
		"the boxes of one loop are not listed one by one"
	);
	assert.doesNotMatch(
		scriptRowsText,
		/div#tweenTwo Script - transform/,
		"a GSAP target is not listed again as script motion"
	);

	const firstTweenBefore = await page.evaluate<number>( "window.tween.totalTime()" );
	await inStyleTools( scrubRowScript( "div#tweenTwo", 0.25 ) );
	const tweenProgress = await page.evaluate<number>( "window.secondTween.progress()" );
	assert.ok(
		Math.abs( tweenProgress - 0.25 ) < 0.1,
		`one GSAP row scrubs its own tween (${tweenProgress})`
	);
	await settle();
	assert.ok(
		await page.evaluate<number>( "window.tween.totalTime()" ) > firstTweenBefore,
		"while the other tween keeps moving"
	);

	const groupShifts = () =>
		page.evaluate<number[]>(
			`[ 0, 1, 2, 3, 4, 5 ].map( ( index ) => new DOMMatrix( getComputedStyle( document.getElementById( "loopBox" + index ) ).transform ).m41 )`
		);
	const hasScrubSheet = () =>
		page.evaluate<boolean>(
			`document.adoptedStyleSheets.some( ( sheet ) => [ ...sheet.cssRules ].some( ( rule ) => rule.cssText.includes( "data-st-scrub" ) ) )`
		);
	await click( "[aria-label='Tools'] button[aria-label='Pause']" );
	const [ pausedShift = 0 ] = await groupShifts();
	await inStyleTools( scrubRowScript( "div#loopBox0 + 5 more", 0.5 ) );
	await settle();
	const scrubbedShifts = await groupShifts();
	const [ scrubbedShift = 0 ] = scrubbedShifts;
	assert.ok(
		scrubbedShifts.every( ( shift ) => Math.abs( shift - scrubbedShift ) < 0.01 ),
		`the boxes of one loop follow one playhead (${scrubbedShifts.join( ", " )})`
	);
	assert.ok(
		Math.abs( scrubbedShift - pausedShift ) > 1,
		`scrubbing a script row moves its elements (${pausedShift} to ${scrubbedShift})`
	);
	assert.ok(
		await page.evaluate<boolean>(
			`window.loggedShifts.some( ( shift ) => Math.abs( shift - ${scrubbedShift} ) < 0.05 )`
		),
		`to a value the page itself wrote (${scrubbedShift})`
	);
	assert.ok( await hasScrubSheet(), "the scrubbed values hold while paused" );
	await click( "[aria-label='Tools'] button[aria-label='Pause']" );
	assert.equal(
		await page.evaluate<number>( `document.querySelectorAll( "[data-st-scrub]" ).length` ),
		0,
		"resuming removes the scrub marks"
	);
	assert.equal( await hasScrubSheet(), false, "and the scrub sheet" );
}, "motion-media.html" );
