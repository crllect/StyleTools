import assert from "node:assert/strict";
import { runTest, scrubRowScript } from "./harness.ts";

await runTest( "dx", async ( { page, settle, inPanel, openStyleTools } ) => {
	const inStyleTools = await openStyleTools();
	await inStyleTools.view( "Tokens" );
	const order = await inStyleTools<string[]>( `
		const unused = await waitFor( () => [ ...document.querySelectorAll( "label.check" ) ].find( ( label ) => /^Unused/.test( label.textContent.trim() ) ) );
		if ( !unused.querySelector( "input" ).checked ) unused.querySelector( "input" ).click();
		await waitFor( () => document.querySelectorAll( ".valueInput" ).length >= 4 );
		return [ ...document.querySelectorAll( ".valueInput" ) ].map( ( input ) => input.getAttribute( "aria-label" ) );
	` );
	assert.deepEqual(
		order,
		[ "--a", "--c", "--z", "--b" ],
		"aliases sit under the variable they point to"
	);

	await inStyleTools.view( "Inspect" );
	const selectedName = () =>
		inStyleTools<string>( `
			await waitFor( () => document.querySelector( ".selectionHeader .selector" ) );
			return document.querySelector( ".selectionHeader .selector" ).textContent;
		` );
	const sidePanelText = () =>
		inStyleTools<string>( `return document.body?.innerText.replace( /\\s+/g, " " ) ?? "";` );

	await page.mouse.click( 60, 35 );
	await settle();
	assert.match( await selectedName(), /first/, "clicking selects the first item" );
	await page.keyboard.press( "Tab" );
	await settle();
	assert.match( await selectedName(), /last/, "Tab skips a sibling that has no box" );
	await page.keyboard.press( "Tab" );
	await settle();
	assert.match( await selectedName(), /first/, "and wraps around at the end" );

	await page.mouse.move( 90, 220 );
	await page.waitForTimeout( 1000 );
	const stack = await inPanel<string[]>( `
		const picker = panel.querySelector( ".stackPicker" );
		return picker && !picker.hidden ? [ ...picker.querySelectorAll( ".stackItem" ) ].map( ( item ) => item.textContent ) : [];
	` );
	assert.ok(
		stack.length >= 4,
		`resting the pointer lists what is stacked there (${stack.join( ", " )})`
	);
	assert.ok(
		stack.some( ( name ) => /inner/.test( name ) ) && stack
			.some( ( name ) => /cover/.test( name ) )
	);
	await inPanel(
		`[ ...panel.querySelectorAll( ".stackItem" ) ].find( ( item ) => /middle/.test( item.textContent ) ).click();`
	);
	await settle();
	assert.match( await selectedName(), /middle/, "picking from the list selects that element" );

	await page.mouse.click( 400, 225 );
	await settle();
	assert.match(
		await sidePanelText(),
		/Width 100px .*Height 50px/,
		"a rotated element reports its own size, not its bounding box"
	);
	assert.match( await sidePanelText(), /Transform rotate\(45deg\)/ );

	await inStyleTools(
		`( await waitFor( () => [ ...document.querySelectorAll( ".viewTab" ) ].find( ( tab ) => tab.textContent === "Motion" ) ) ).click();`
	);
	const motionText = await inStyleTools<string>( `
		for ( let attempt = 0; attempt < 80 && !/div#mover Script -/.test( document.body.innerText ); attempt++ ) {
			await new Promise( ( resolve ) => setTimeout( resolve, 50 ) );
		}
		return document.body.innerText.replace( /\\s+/g, " " );
	` );
	assert.match(
		motionText,
		/div#mover Script - transform/,
		"script-driven motion is listed with what it changes"
	);
	assert.match(
		motionText,
		/animateMotion SVG animation - svg#drawing - 2\.00 s - loops/,
		"an SVG animation is listed under what it animates"
	);

	await page.keyboard.press( "p" );
	await settle();
	const svgTime = () =>
		page.evaluate<number>( `document.getElementById( "drawing" ).getCurrentTime()` );
	const before = await svgTime();
	await page.waitForTimeout( 400 );
	assert.equal( await svgTime(), before, "pausing holds SVG animations too" );
	assert.match(
		await sidePanelText(),
		/div#mover Script/,
		"script rows stay listed while paused"
	);
	await page.keyboard.press( "p" );
	await settle();
	assert.ok( await svgTime() > before, "and they resume" );

	await page.evaluate( `
		const spinner = '<svg class="spinnerIcon" width="20" height="20"><circle cx="10" cy="10" r="4"><animate attributeName="r" values="4;8;4" dur="1s" repeatCount="indefinite" /></circle></svg>';
		const mixed = '<svg id="mixed" width="20" height="20"><rect width="10" height="10"><animate attributeName="width" values="10;20;10" dur="3s" repeatCount="indefinite" /><animate attributeName="height" values="10;20;10" dur="2s" repeatCount="indefinite" /></rect></svg>';
		document.body.insertAdjacentHTML( "beforeend", spinner.repeat( 10 ) + mixed );
	` );
	const svgRowsText = await inStyleTools<string>( `
		await waitFor( () => /svg#mixed/.test( document.body.innerText ) && /spinnerIcon/.test( document.body.innerText ), 5000 );
		return document.body.innerText.replace( /\\s+/g, " " );
	` );
	assert.match(
		svgRowsText,
		/r SVG animation - svg\.spinnerIcon x 10 - 1\.00 s - loops/,
		"identical SVG animations on one clock share one row"
	);
	assert.equal(
		svgRowsText.match( /spinnerIcon/g )?.length,
		1,
		"and are not listed one by one"
	);
	assert.match(
		svgRowsText,
		/2 SVG animations SVG animation - svg#mixed - 3\.00 s - loops/,
		"an svg with different animations is one row named by their count"
	);
	const svgClocks = () =>
		page.evaluate<{ spinners: number[]; mixed: number }>( `( {
			spinners: [ ...document.querySelectorAll( ".spinnerIcon" ) ].map( ( svg ) => svg.getCurrentTime() ),
			mixed: document.getElementById( "mixed" ).getCurrentTime()
		} )` );
	const mixedBefore = ( await svgClocks() ).mixed;
	await inStyleTools( scrubRowScript( "r", 0.5 ) );
	const scrubbedClocks = await svgClocks();
	const [ firstSpinner = 0 ] = scrubbedClocks.spinners;
	assert.ok(
		scrubbedClocks.spinners.every( ( time ) => Math.abs( time - firstSpinner ) < 0.02 ),
		`scrubbing the row moves every spinner together (${scrubbedClocks.spinners.join( ", " )})`
	);
	assert.ok(
		firstSpinner >= 0.45 && firstSpinner < 0.9,
		`to the middle of their cycle (${firstSpinner})`
	);
	assert.ok(
		scrubbedClocks.mixed >= mixedBefore,
		`while the other svg keeps its own clock (${mixedBefore} to ${scrubbedClocks.mixed})`
	);
}, "dx.html" );
