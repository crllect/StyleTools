import assert from "node:assert/strict";
import { runTest } from "./harness.ts";

await runTest(
	"topLayer",
	async ( { page, settle, inPanel, drag, openStyleTools } ) => {
		const target = await page.locator( "p" ).boundingBox();
		if ( !target ) throw new Error( "No p" );
		await page.mouse.move( target.x + 20, target.y + target.height / 2 );
		await page.waitForTimeout( 1000 );
		const label = await inPanel<{ x: number; y: number; width: number; height: number }>( `
			const canvas = panel.querySelector( "canvas.overlay" );
			const opaque = await waitFor( () => {
				const { width, height } = canvas;
				const pixels = canvas.getContext( "2d" ).getImageData( 0, 0, width, height ).data;
				let left = width;
				let top = height;
				let right = -1;
				let bottom = -1;
				for ( let index = 3; index < pixels.length; index += 4 ) {
					if ( pixels[index] !== 255 ) continue;
					const pixel = ( index - 3 ) / 4;
					const x = pixel % width;
					const y = Math.floor( pixel / width );
					left = Math.min( left, x );
					top = Math.min( top, y );
					right = Math.max( right, x );
					bottom = Math.max( bottom, y );
				}
				return right < 0 ? null : { left, top, right, bottom };
			} );
			const box = canvas.getBoundingClientRect();
			const scale = canvas.width / box.width;
			return {
				x: box.left + opaque.left / scale + 3,
				y: box.top + opaque.top / scale + 3,
				width: ( opaque.right - opaque.left + 1 ) / scale - 6,
				height: ( opaque.bottom - opaque.top + 1 ) / scale - 6
			};
		` );
		const shot = () => page.screenshot( { clip: label } );
		const before = await shot();
		await page.evaluate( `document.getElementById( "dialog" ).showModal()` );
		await settle();
		assert.equal(
			await page.evaluate<boolean>(
				`document.querySelector( "style-tools" ).matches( ":popover-open" )`
			),
			true
		);
		assert.ok(
			before.equals( await shot() ),
			"a modal with a blurred backdrop opens under StyleTools' layer, so the hover highlight's label is not blurred"
		);

		const hostParent = () =>
			page.evaluate<string>( `( () => {
				const host = document.querySelector( "style-tools" )
					?? document.getElementById( "shadowHost" ).shadowRoot.querySelector( "style-tools" );
				const parent = host?.parentElement;
				return parent ? parent.id || parent.localName : "none";
			} )()` );
		const centerOf = async ( selector: string ) => {
			const box = await page.locator( selector ).boundingBox();
			if ( !box ) throw new Error( `No ${selector}` );
			return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
		};
		const pageCounts = () =>
			page.evaluate<{ buttons: number; page: number }>(
				`( { buttons: window.buttonClicks, page: window.pageClicks } )`
			);
		const isOpen = ( script: string ) => page.evaluate<boolean>( `${script}.open` );
		const styleTools = await openStyleTools();
		const selectionText = async () => {
			await page.waitForTimeout( 300 );
			return styleTools.text();
		};
		const clickAt = async ( { x, y }: { x: number; y: number } ) => {
			await page.mouse.move( x - 6, y, { steps: 2 } );
			await page.mouse.move( x, y, { steps: 2 } );
			await settle();
			await page.mouse.click( x, y );
			await settle();
		};

		await styleTools.view( "Inspect" );
		assert.equal( await hostParent(), "dialog", "StyleTools' layer moves into the open modal" );
		const countsBefore = await pageCounts();
		await clickAt( await centerOf( "#inside" ) );
		assert.match(
			await selectionText(),
			/#inside/,
			"Select picks an element inside the modal"
		);
		assert.deepEqual( await pageCounts(), countsBefore, "the page sees none of those clicks" );
		const dialogPadding = await centerOf( "#inside" );
		await clickAt( { x: dialogPadding.x, y: dialogPadding.y + 28 } );
		assert.equal(
			await isOpen( `document.getElementById( "dialog" )` ),
			true,
			"a click on the dialog itself doesn't reach its close handler"
		);

		await styleTools.view( "Measure" );
		await page.keyboard.press( "m" );
		await settle();
		const inside = await centerOf( "#inside" );
		await drag( [ inside.x - 40, inside.y - 10 ], [ inside.x + 40, inside.y + 10 ] );
		await page.waitForTimeout( 350 );
		assert.match(
			await styleTools.text(),
			/Width [\d.]+px/,
			"Measure draws inside the modal"
		);
		assert.equal( await isOpen( `document.getElementById( "dialog" )` ), true );

		await styleTools.view( "Inspect" );
		await page.keyboard.press( "v" );
		await settle();
		await page.evaluate( `document.getElementById( "nested" ).showModal()` );
		await settle();
		assert.equal( await hostParent(), "nested", "a nested modal takes the layer" );
		await clickAt( await centerOf( "#nestedButton" ) );
		assert.match( await selectionText(), /#nestedButton/, "Select works in the nested modal" );
		await page.evaluate( `document.getElementById( "nested" ).close()` );
		await settle();
		assert.equal(
			await hostParent(),
			"dialog",
			"closing it returns the layer to the first modal"
		);

		const homeAfterRemovalMs = await page.evaluate<number>( `new Promise( ( resolve ) => {
			const start = performance.now();
			document.getElementById( "dialog" ).remove();
			const check = () => {
				if ( document.querySelector( "style-tools" )?.parentElement === document.documentElement ) {
					resolve( performance.now() - start );
				} else if ( performance.now() - start > 1000 ) resolve( Infinity );
				else requestAnimationFrame( check );
			};
			check();
		} )` );
		assert.ok(
			homeAfterRemovalMs <= 100,
			`removing the open modal brings the layer home within 100 ms (${homeAfterRemovalMs} ms)`
		);
		await clickAt( await centerOf( "p" ) );
		assert.match( await selectionText(), /\bp\b/, "and the tools still work" );

		await page.evaluate(
			`document.getElementById( "shadowHost" ).shadowRoot.getElementById( "shadowDialog" ).showModal()`
		);
		await settle();
		const shadowButton = await centerOf( "#shadowButton" );
		await clickAt( shadowButton );
		assert.equal(
			await hostParent(),
			"shadowDialog",
			"the layer follows a modal in a shadow root"
		);
		assert.match(
			await selectionText(),
			/#shadowButton/,
			"Select works in a shadow root's modal"
		);
		await page.evaluate(
			`document.getElementById( "shadowHost" ).shadowRoot.getElementById( "shadowDialog" ).close()`
		);
		await page.waitForTimeout( 100 );
		assert.equal( await hostParent(), "html", "closing it brings the layer home" );

		await page.evaluate( `document.getElementById( "light" ).showModal()` );
		await settle();
		await clickAt( { x: 20, y: 20 } );
		assert.equal(
			await isOpen( `document.getElementById( "light" )` ),
			true,
			"a click outside a light-dismiss dialog doesn't close it"
		);
		await clickAt( await centerOf( "#lightButton" ) );
		assert.match( await selectionText(), /#lightButton/ );
		assert.equal( await isOpen( `document.getElementById( "light" )` ), true );

		await styleTools.view( "Components" );
		await page.keyboard.press( "c" );
		await settle();
		const light = await centerOf( "#lightButton" );
		await page.mouse.move( light.x - 6, light.y, { steps: 2 } );
		await page.mouse.move( light.x, light.y, { steps: 2 } );
		await settle();
		await page.keyboard.press( "ArrowUp" );
		await settle();
		await page.mouse.down();
		await page.mouse.up();
		const html = await styleTools<string>( `
			const read = () => document.querySelector( '[aria-label="Code"] pre[aria-label="HTML code"]' )?.textContent ?? "";
			await waitFor( () => read().includes( "Light" ), 10000 );
			return read();
		` );
		assert.match( html, /<dialog/, "the dialog itself is captured" );
		assert.doesNotMatch( html, /style-tools/, "without StyleTools' layer inside it" );
		assert.equal(
			await hostParent(),
			"light",
			"and the layer is back in the modal afterwards"
		);
	},
	"top-layer.html"
);
