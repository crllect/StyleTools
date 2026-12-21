import assert from "node:assert/strict";
import { eventually, runTest } from "./harness.ts";
import { capturePageFromPanel, openSavedPage, viewport } from "./pageCaptureSteps.ts";

type Rgb = [ number, number, number ];

type ShotRead = {
	width: number;
	height: number;
	headerRows: number[];
	stickyRows: number[];
	bands: Rgb[];
};

type Region = { left: number; top: number; width: number; height: number };

const sectionHeight = 800;
const documentHeight = sectionHeight * 5;
const headerHeight = 60;
const stickyHeight = 40;
const startScroll = 1234;
const bandColors: Rgb[] = [
	[ 0xc0, 0x39, 0x2b ],
	[ 0x27, 0xae, 0x60 ],
	[ 0x29, 0x80, 0xb9 ],
	[ 0xf1, 0xc4, 0x0f ],
	[ 0x8e, 0x44, 0xad ]
];

const shotReadScript = ( index: number ) =>
	`( async () => {
	const files = [];
	const walk = async ( directory ) => {
		for await ( const [ name, handle ] of directory.entries() ) {
			if ( handle.kind === "directory" ) await walk( handle );
			else if ( name.startsWith( "page-screenshot" ) ) files.push( await handle.getFile() );
		}
	};
	await walk( await navigator.storage.getDirectory() );
	files.sort( ( first, second ) => first.lastModified - second.lastModified );
	const file = files[${index}];
	if ( !file ) return null;
	const bitmap = await createImageBitmap( file );
	const { width, height } = bitmap;
	const canvas = new OffscreenCanvas( width, height );
	const context = canvas.getContext( "2d" );
	context.drawImage( bitmap, 0, 0 );
	const data = context.getImageData( 0, 0, width, height ).data;
	const at = ( x, y ) => [ ...data.subarray( ( y * width + x ) * 4, ( y * width + x ) * 4 + 3 ) ];
	const rowsWhere = ( isColor ) => {
		const rows = [];
		for ( let y = 0; y < height; y++ ) if ( isColor( at( Math.round( width / 2 ), y ) ) ) rows.push( y );
		return rows;
	};
	const scale = width / ${viewport.width};
	return {
		width,
		height,
		headerRows: rowsWhere( ( [ red, green, blue ] ) => red > 240 && green < 20 && blue > 240 ),
		stickyRows: rowsWhere( ( [ red, green, blue ] ) => red < 20 && green > 240 && blue > 240 ),
		bands: [ 0, 1, 2, 3, 4 ].map( ( band ) =>
			at( Math.round( width / 2 ), Math.round( ( band * ${sectionHeight} + ${
		sectionHeight / 2
	} ) * scale ) )
		)
	};
} )()`;

const isNear = ( color: number[], expected: Rgb ) =>
	color.every( ( channel, index ) => Math.abs( channel - ( expected[index] ?? 0 ) ) <= 2 );

const isRun = ( rows: number[] ) =>
	rows.every( ( row, index ) => index === 0 || row === ( rows[index - 1] ?? 0 ) + 1 );

await runTest(
	"fullPageShot",
	async ( { page, openStyleTools, extensionOrigin, fixtureOrigin, settle } ) => {
		const styleTools = await openStyleTools();
		const capture = async () => {
			await page.bringToFront();
			await styleTools.view( "Record" );
			await page.evaluate(
				`window.scrollTo( { top: ${startScroll}, behavior: "instant" } )`
			);
			await page.mouse.move( viewport.width - 2, viewport.height - 2 );
			await settle();
			assert.match( await capturePageFromPanel( styleTools ), /^Saved/ );
			assert.equal(
				await page.evaluate<number>( "window.scrollY" ),
				startScroll,
				"the scroll position is restored"
			);
			assert.deepEqual(
				await page.evaluate<(string | null)[]>(
					"[ 'header', '.sticky', 'html' ].map( ( selector ) => document.querySelector( selector ).getAttribute( 'style' ) )"
				),
				[ null, null, null ],
				"no inline style is left on the page"
			);
		};

		await capture();
		const gallery = await page.context().newPage();
		await gallery.goto( `${extensionOrigin}/gallery/gallery.html` );
		const shot = await gallery.evaluate<ShotRead | null>( shotReadScript( 0 ) );
		if ( !shot ) throw new Error( "No screenshot was saved" );
		const scale = shot.width / viewport.width;
		assert.equal(
			shot.height,
			Math.round( documentHeight * scale ),
			"the screenshot covers the whole page"
		);
		shot.bands.forEach( ( color, band ) =>
			assert.ok(
				isNear( color, bandColors[band] ?? [ 0, 0, 0 ] ),
				`band ${band} sits at its document offset (${color.join( "," )})`
			)
		);
		assert.equal( shot.headerRows[0], 0, "the fixed header starts the page" );
		assert.equal(
			shot.headerRows.length,
			Math.round( headerHeight * scale ),
			"the fixed header appears once"
		);
		assert.ok( isRun( shot.headerRows ), "the header rows are one block" );
		assert.equal(
			shot.stickyRows[0],
			Math.round( sectionHeight * scale ),
			"the sticky bar sits where it is at the top of the page"
		);
		assert.equal(
			shot.stickyRows.length,
			Math.round( stickyHeight * scale ),
			"the sticky bar appears once"
		);

		await openSavedPage( gallery, extensionOrigin, /Full page shot fixture/ );
		const details = gallery.locator( ".libraryView:not([hidden]) section.group", {
			has: gallery.locator( ".groupTitle", { hasText: /^Details$/ } )
		} );
		assert.match(
			await details.innerText(),
			/Screenshot\s+Full page/,
			"the details say the screenshot is the full page"
		);

		await page.goto( `${fixtureOrigin}/full-page-shot.html?build=2` );
		await settle();
		await capture();

		await gallery.goto( `${extensionOrigin}/gallery/gallery.html#project/localhost` );
		const history = gallery.locator( "[aria-label=\"History\"]" );
		await history.waitFor();
		for ( const box of await history.locator( "input[type=checkbox]" ).all() ) {
			await box.check();
		}
		await history.getByRole( "button", { name: "Compare" } ).click();
		await gallery.waitForSelector( "[aria-label=\"Changed elements\"]" );
		await gallery.evaluate( `( () => {
			window.longTasks = [];
			new PerformanceObserver( ( list ) => {
				for ( const entry of list.getEntries() ) window.longTasks.push( entry.duration );
			} ).observe( { type: "longtask" } );
			return 0;
		} )()` );
		await gallery
			.locator( "[aria-label=\"View\"] .segment", { hasText: "Difference" } )
			.click();
		const regions = await eventually(
			() =>
				gallery.evaluate<Region[] | null>( `( () => {
					const canvas = document.querySelector( ".differenceImage" );
					return canvas?.dataset.regions ? JSON.parse( canvas.dataset.regions ) : null;
				} )()` ),
			( found ) => found !== null
		);
		if ( !regions ) throw new Error( "No difference was drawn" );
		const inCss = regions.map( ( region ) => ( {
			top: region.top / scale,
			bottom: ( region.top + region.height ) / scale
		} ) );
		assert.equal( inCss.length, 1, "one region changed" );
		assert.ok(
			Math.abs( ( inCss[0]?.top ?? 0 ) - sectionHeight * 2 ) <= 2
				&& Math.abs( ( inCss[0]?.bottom ?? 0 ) - sectionHeight * 3 ) <= 2,
			`the changed band is outlined (${JSON.stringify( inCss )})`
		);
		await gallery.waitForTimeout( 300 );
		const longTasks = await gallery.evaluate<number[]>( "window.longTasks" );
		assert.ok(
			longTasks.every( ( duration ) => duration <= 50 ),
			`no long task while comparing (${longTasks.join( ", " )})`
		);
	},
	"full-page-shot.html",
	180_000
);
