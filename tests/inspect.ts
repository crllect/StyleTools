import assert from "node:assert/strict";
import { runTest } from "./harness.ts";

await runTest(
	"inspect",
	async ( { page, inPanel, settle, openStyleTools } ) => {
		const styleTools = await openStyleTools();
		const text = async () => {
			await page.waitForTimeout( 200 );
			return styleTools.text();
		};
		const pressAndRead = async ( key: string ) => {
			await page.keyboard.press( key );
			await settle();
			return text();
		};

		await styleTools.view( "Inspect" );
		await page.mouse.move( 200, 400 );
		await settle();
		await page.screenshot( { path: "artifacts/inspect.png" } );

		await page.mouse.click( 200, 400 );
		await settle();
		assert.match( await text(), /#box/ );
		assert.match( await text(), /Width 230px .*Height 150px/ );
		assert.match( await text(), /Padding 10/ );
		assert.match( await text(), /Font size 20/ );
		assert.equal( await page.evaluate<number>( "window.clicks ?? 0" ), 0 );

		await page.mouse.click( 530, 310 );
		assert.equal(
			await page.evaluate<number>( "window.clicks ?? 0" ),
			0,
			"the select tool keeps the page from receiving clicks"
		);
		assert.match( await text(), /#counter/, "clicking with the select tool selects instead" );
		await page.keyboard.down( "z" );
		await settle();
		await page.mouse.click( 530, 310 );
		await page.keyboard.up( "z" );
		await settle();
		assert.equal(
			await page.evaluate<number>( "window.clicks ?? 0" ),
			1,
			"holding Z lets a click through to the page"
		);
		assert.match( await text(), /#counter/, "the click through didn't change the selection" );

		await page.mouse.click( 530, 447 );
		await settle();
		assert.match( await text(), /li\.menuItem:nth-child\(2\)/ );
		assert.match( await pressAndRead( "ArrowRight" ), /li\.menuItem:nth-child\(3\)/ );
		assert.match( await pressAndRead( "ArrowLeft" ), /li\.menuItem:nth-child\(2\)/ );
		assert.match( await pressAndRead( "ArrowUp" ), /ul\.menu / );
		assert.match( await pressAndRead( "ArrowDown" ), /li\.menuItem:nth-child\(1\)/ );
		assert.match(
			await pressAndRead( "Tab" ),
			/li\.menuItem:nth-child\(2\)/,
			"Tab moves to the next sibling"
		);
		assert.match( await pressAndRead( "Shift+Tab" ), /li\.menuItem:nth-child\(1\)/ );
		assert.match(
			await pressAndRead( "Enter" ),
			/li\.menuItem:nth-child\(1\)/,
			"Enter doesn't walk; the arrows do"
		);

		const emptySpot = await page.evaluate<{ x: number; y: number } | null>( `( () => {
			for ( let y = 790; y > 0; y -= 30 ) {
				for ( let x = 1190; x > 0; x -= 30 ) {
					const found = document.elementsFromPoint( x, y ).find( ( element ) => element.localName !== "style-tools" );
					if ( found === document.documentElement || found === document.body ) return { x, y };
				}
			}
			return null;
		} )()` );
		if ( !emptySpot ) throw new Error( "The fixture has no empty spot" );
		const overlayAlpha = ( x: number, y: number ) =>
			inPanel<number>( `
				const canvas = panel.querySelector( "canvas.overlay" );
				const scale = canvas.width / canvas.clientWidth;
				return canvas.getContext( "2d" ).getImageData( ${x} * scale, ${y} * scale, 1, 1 ).data[3];
			` );
		await page.mouse.move( 200, 400 );
		await settle();
		assert.ok( await overlayAlpha( 200, 400 ) > 0, "hovering an element highlights it" );
		await page.mouse.move( emptySpot.x, emptySpot.y );
		await settle();
		assert.equal(
			await overlayAlpha( emptySpot.x, emptySpot.y ),
			0,
			"empty page space isn't highlighted"
		);
		assert.equal( await overlayAlpha( 200, 400 ), 0, "and the last hover is gone" );
		await page.mouse.move( 200, 400 );
		await settle();
		await inPanel(
			`panel.querySelector( ".shield" ).dispatchEvent( new PointerEvent( "pointerleave" ) );`
		);
		await settle();
		assert.equal( await overlayAlpha( 200, 400 ), 0, "leaving the page clears the hover" );

		await page.mouse.click( 200, 400 );
		await settle();
		assert.match( await text(), /#box/ );
		await page.mouse.click( emptySpot.x, emptySpot.y );
		assert.match( await text(), /Nothing selected/i, "clicking empty space deselects" );

		const overlayPixel = ( x: number, y: number ) =>
			inPanel<number[]>( `
				const canvas = panel.querySelector( "canvas.overlay" );
				const scale = canvas.width / canvas.clientWidth;
				return [ ...canvas.getContext( "2d" ).getImageData( ${x} * scale, ${y} * scale, 1, 1 ).data ];
			` );
		const isDistanceRed = ( [ red = 0, green = 0, blue = 0 ]: number[] ) =>
			red > 200 && green < 110 && blue < 80;
		await page.mouse.click( 200, 400 );
		await page.keyboard.down( "Alt" );
		await page.mouse.move( 530, 310 );
		await settle();
		const linePixels = [ await overlayPixel( 425, 320 ), await overlayPixel( 425, 321 ) ];
		assert.ok(
			linePixels.some( isDistanceRed ),
			`holding Alt draws the gap from the box to the button in red (${
				JSON.stringify( linePixels )
			})`
		);
		await page.screenshot( { path: "artifacts/distances.png" } );
		await page.keyboard.up( "Alt" );
		await settle();
		assert.ok(
			!( await Promise.all( [ overlayPixel( 425, 320 ), overlayPixel( 425, 321 ) ] ) ).some(
				isDistanceRed
			),
			"letting go of Alt removes it"
		);
	}
);
