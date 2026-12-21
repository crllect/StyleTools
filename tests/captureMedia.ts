import assert from "node:assert/strict";
import type { Page } from "playwright";
import { runTest } from "./harness.ts";
import { flatMatchOf, imageDifference } from "./imageDifference.ts";

type Captured = { document: string; html: string; css: string; animations: string[] };

const readCapture = ( previous: Captured ) => `
	const previous = ${JSON.stringify( previous )};
	const read = () => document.querySelector( '[aria-label="States"] iframe' )?.getAttribute( "srcdoc" ) ?? "";
	const code = ( title ) =>
		document.querySelector( \`[aria-label="Code"] pre[aria-label="\${title} code"]\` )?.textContent ?? "";
	const isFinished = () =>
		read() !== previous.document
		&& read().includes( 'url("data:image/png' )
		&& code( "HTML" ) !== ""
		&& code( "HTML" ) !== previous.html;
	await waitFor( isFinished, 15000 );
	return {
		document: read(),
		html: code( "HTML" ),
		css: code( "CSS" ),
		animations: [ ...document.querySelectorAll( '[aria-label="Animations"] .codePartTitle' ) ].map(
			( title ) => title.textContent.trim()
		)
	};
`;

await runTest(
	"captureMedia",
	async ( { page, openStyleTools, settle } ) => {
		const styleTools = await openStyleTools();
		await styleTools.view( "Components" );
		await page.keyboard.press( "c" );
		let previous: Captured = { document: "", html: "", css: "", animations: [] };

		const captureAt = async ( x: number, y: number, upSteps = 0 ) => {
			await page.mouse.move( x, y, { steps: 2 } );
			await settle();
			for ( let step = 0; step < upSteps; step++ ) await page.keyboard.press( "ArrowUp" );
			await page.mouse.click( x, y );
			const captured = await styleTools<Captured>( readCapture( previous ) );
			previous = captured;
			await page.mouse.move( 1, 1 );
			return captured;
		};
		const boxOf = async ( selector: string ) => {
			const box = await page.locator( selector ).boundingBox();
			if ( !box ) throw new Error( `No box for ${selector}` );
			return box;
		};
		const withPreview = async <Result>(
			document: string,
			work: ( preview: Page ) => Promise<Result>
		) => {
			const preview = await page.context().newPage();
			try {
				await preview.setViewportSize( { width: 1200, height: 800 } );
				await preview.route( "**/sprite.svg", ( route ) => route.abort() );
				await preview.setContent( document );
				return await work( preview );
			} finally {
				await preview.close();
			}
		};

		const canvasBox = await boxOf( "#drawing" );
		const liveCanvas = await page.screenshot( {
			clip: {
				x: canvasBox.x,
				y: canvasBox.y,
				width: canvasBox.width,
				height: canvasBox.height
			}
		} );
		const canvasCard = await captureAt( canvasBox.x + 20, canvasBox.y + 20 );
		assert.doesNotMatch( canvasCard.html, /<canvas/, "a canvas is written as its still" );
		assert.match( canvasCard.html, /<img[^>]+src="assets\/canvas\.webp"/ );
		const canvasDifference = await withPreview( canvasCard.document, async ( preview ) => {
			assert.ok(
				await preview.evaluate<boolean>(
					"document.querySelector( 'body > :first-child img' )?.naturalWidth > 0"
				),
				"the canvas still loads in the preview"
			);
			const stillPicture = await preview.locator( "body > :first-child img" ).screenshot();
			return await imageDifference( preview, liveCanvas, stillPicture, {
				tolerance: 24,
				maxShift: 1
			} );
		} );
		assert.ok(
			flatMatchOf( canvasDifference ) > 0.95,
			`the still shows the canvas pixels: ${JSON.stringify( canvasDifference )}`
		);

		const tileBox = await boxOf( "fancy-tile" );
		const tile = await captureAt( tileBox.x + 24, tileBox.y + 20, 1 );
		assert.match( tile.html, /Shadow label/, "shadow-root content is captured" );
		assert.match( tile.html, /Slotted text/, "slotted content sits where its slot was" );
		assert.doesNotMatch( tile.html, /fancy-tile|<slot/, "the copy needs no custom element" );
		assert.match(
			await withPreview(
				tile.document,
				( preview ) =>
					preview.evaluate<string>(
						"document.querySelector( 'body > :first-child' ).innerText"
					)
			),
			/Shadow label\s+Slotted text/,
			"the capture renders the shadow text and the slotted text in order"
		);

		const iconBox = await boxOf( ".icon-link" );
		const icon = await captureAt(
			iconBox.x + iconBox.width / 2,
			iconBox.y + iconBox.height / 2
		);
		assert.match( icon.html, /<symbol[^>]+id="star"/, "the external sprite symbol is copied" );
		assert.match( icon.html, /<use[^>]* href="#star"/, "the use points at the copied symbol" );
		assert.ok(
			await withPreview( icon.document, ( preview ) =>
				preview.evaluate<boolean>(
					"document.querySelector( 'body > :first-child use' ).getBBox().width > 0"
				) ),
			"the icon draws without the sprite file"
		);

		const buttonBox = await boxOf( ".motion-button" );
		const button = await captureAt( buttonBox.x + buttonBox.width - 16, buttonBox.y + 12 );
		assert.match( button.css, /@property --angle/, "the animated registered property is kept" );
		assert.match( button.css, /--angle: 360deg/ );
		assert.match( button.css, /--bar-height: 20px/, "keyframe variables are defined" );
		assert.match(
			button.css,
			/animation: [\w-]+ (800ms|0\.8s) ease-out/,
			"the script animation is CSS"
		);
		assert.doesNotMatch(
			button.css,
			/opacity: 0\.\d{3}/,
			"no value caught in the middle of an animation"
		);
		assert.equal(
			button.animations.length,
			3,
			`every animation is listed: ${button.animations}`
		);
		assert.ok(
			button.animations.some( ( title ) => /^spin - 2s infinite$/.test( title ) ),
			`the spin animation has its timing: ${button.animations}`
		);
		assert.equal(
			await withPreview(
				button.document,
				( preview ) => preview.evaluate<number>( "document.getAnimations().length" )
			),
			await page.evaluate<number>(
				"document.querySelector( '.motion-button' ).getAnimations( { subtree: true } ).length"
			),
			"the capture runs as many animations as the live button"
		);
	},
	"capture-media.html",
	180_000
);
