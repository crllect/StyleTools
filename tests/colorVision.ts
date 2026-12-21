import assert from "node:assert/strict";
import type { Page } from "playwright";
import { visionMatrices } from "../src/shared/color/visionMatrices.ts";
import { eventually, runTest } from "./harness.ts";

type Rgb = [ number, number, number ];

type Point = { x: number; y: number };

const tolerance = 2;

const blocks: Record<string, Rgb> = {
	red: [ 255, 0, 0 ],
	green: [ 0, 255, 0 ],
	blue: [ 0, 0, 255 ]
};

const toLinear = ( channel: number ) => {
	const value = channel / 255;
	return value <= 0.04045 ? value / 12.92 : ( ( value + 0.055 ) / 1.055 ) ** 2.4;
};

const toSrgb = ( linear: number ) => {
	const value = Math.min( Math.max( linear, 0 ), 1 );
	const encoded = value <= 0.0031308 ? value * 12.92 : 1.055 * value ** ( 1 / 2.4 ) - 0.055;
	return Math.round( encoded * 255 );
};

const simulated = ( color: Rgb, vision: keyof typeof visionMatrices ): Rgb => {
	const linear = color.map( toLinear );
	const [ red = 0, green = 0, blue = 0 ] = visionMatrices[vision].map( ( row ) =>
		toSrgb( row.reduce( ( sum, weight, index ) => sum + weight * ( linear[index] ?? 0 ), 0 ) )
	);
	return [ red, green, blue ];
};

const pixelsAt = async ( page: Page, points: Point[] ) => {
	const png = ( await page.screenshot() ).toString( "base64" );
	return page.evaluate<Rgb[]>( `( async () => {
		const image = new Image();
		image.src = "data:image/png;base64,${png}";
		await image.decode();
		const scale = image.width / innerWidth;
		const canvas = new OffscreenCanvas( image.width, image.height );
		const context = canvas.getContext( "2d" );
		context.drawImage( image, 0, 0 );
		return ${JSON.stringify( points )}.map( ( { x, y } ) =>
			[ ...context.getImageData( Math.round( x * scale ), Math.round( y * scale ), 1, 1 ).data.slice( 0, 3 ) ]
		);
	} )()` );
};

const isClose = ( found: Rgb, expected: Rgb ) =>
	found.every( ( channel, index ) =>
		Math.abs( channel - ( expected[index] ?? 0 ) ) <= tolerance
	);

await runTest(
	"colorVision",
	async ( { page, settle, inPanel, openStyleTools } ) => {
		await page.evaluate( `document.getElementById( "dialog" ).showModal()` );
		const centers = await page.evaluate<Record<string, Point>>( `( () => {
			const centerOf = ( element, offset = { left: 0, top: 0 } ) => {
				const box = element.getBoundingClientRect();
				return { x: offset.left + box.left + box.width / 2, y: offset.top + box.top + box.height / 2 };
			};
			const frame = document.getElementById( "frame" );
			return {
				red: centerOf( document.getElementById( "red" ) ),
				green: centerOf( frame.contentDocument.getElementById( "green" ), frame.getBoundingClientRect() ),
				blue: centerOf( document.getElementById( "blue" ) )
			};
		} )()` );
		const names = Object.keys( blocks );
		const points = names.map( ( name ) => centers[name] ?? { x: 0, y: 0 } );
		const pageMarkup = () =>
			page.evaluate<string>( `( () => {
				const copy = document.documentElement.cloneNode( true );
				copy.querySelectorAll( "style-tools" ).forEach( ( host ) => host.remove() );
				return copy.outerHTML;
			} )()` );
		const original = await pixelsAt( page, points );
		names.forEach( ( name, index ) =>
			assert.deepEqual( original[index], blocks[name], `${name} starts unfiltered` )
		);
		const markupBefore = await pageMarkup();

		const styleTools = await openStyleTools();
		await styleTools.view( "Colors" );
		const pickVision = ( label: string ) =>
			styleTools( `
				const group = await waitFor( () => document.querySelector( "[aria-label='Simulated color vision']" ) );
				byText( "[aria-label='Simulated color vision'] button", ${
				JSON.stringify( label )
			} ).click();
				await waitFor( () => group.querySelector( "[aria-checked='true']" )?.textContent === ${
				JSON.stringify( label )
			} );
			` );

		for (
			const [ vision, label ] of [
				[ "protanopia", "Protanopia" ],
				[ "deuteranopia", "Deuteranopia" ],
				[ "tritanopia", "Tritanopia" ],
				[ "achromatopsia", "Achromatopsia" ]
			] as const
		) {
			await pickVision( label );
			const expected = names.map( ( name ) =>
				simulated( blocks[name] ?? [ 0, 0, 0 ], vision )
			);
			const found = await eventually(
				() => pixelsAt( page, points ),
				( current ) =>
					current.every( ( color, index ) =>
						isClose( color, expected[index] ?? [ 0, 0, 0 ] )
					),
				3000
			);
			names.forEach( ( name, index ) =>
				assert.ok(
					isClose( found[index] ?? [ 0, 0, 0 ], expected[index] ?? [ 0, 0, 0 ] ),
					`${vision}: ${name} reads ${found[index]?.join( " " )}, expected ${
						expected[index]?.join( " " )
					} (top page, iframe and modal dialog)`
				)
			);
		}
		assert.equal(
			await pageMarkup(),
			markupBefore,
			"the simulation adds nothing to the page outside StyleTools"
		);

		await pickVision( "Protanopia" );
		await page.evaluate( `document.getElementById( "dialog" ).close()` );
		await page.keyboard.press( "i" );
		await settle();
		const red = centers.red ?? { x: 0, y: 0 };
		await page.mouse.move( red.x - 10, red.y );
		await page.mouse.move( red.x, red.y, { steps: 3 } );
		await page.waitForTimeout( 400 );
		await page.mouse.click( red.x, red.y );
		const toast = await eventually(
			() => inPanel<string>( `return panel.querySelector( ".toast" )?.textContent ?? "";` ),
			( text ) => text.startsWith( "Copied" )
		);
		assert.equal(
			toast,
			"Copied #ff0000",
			"the picker reads the real color under the simulation"
		);

		await styleTools.view( "Home" );
		await styleTools( `byText( "[aria-label='This page'] button", "Reset" ).click();` );
		await settle();
		assert.deepEqual(
			await eventually(
				() => pixelsAt( page, points.slice( 0, 2 ) ),
				( current ) =>
					current.every( ( color, index ) =>
						isClose( color, original[index] ?? [ 0, 0, 0 ] )
					)
			),
			original.slice( 0, 2 ),
			"Reset turns the simulation off"
		);
	},
	"color-vision.html"
);
