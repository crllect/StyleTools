import assert from "node:assert/strict";
import type { TestSession } from "./harness.ts";
import { eventually, openTestSession } from "./harness.ts";

type LoupeBox = {
	hidden: boolean;
	left: number;
	top: number;
	clientWidth: number;
	clientHeight: number;
	width: number;
	height: number;
};

type FooterReading = {
	surface: number[];
	swatch: number[] | null;
	center: number[];
	inkMiddle: number | null;
	expectedMiddle: number;
};

const gap = 24;
const footerHeight = 26;
const radii = [ 4, 7, 10 ];
const zooms = [ 6, 10, 14 ];
const minimumSwatchWidth = 90;
const surfaceColor = [ 21, 22, 27 ];
const solidHex = "#2A9D8F";
const stripeHome = { x: 100, y: 100 };
const arrowPresses = 20;
const columnsPerBand = 250;
const bandStep = 30;

const hexOf = ( channels: number[] ) =>
	`#${
		channels.slice( 0, 3 ).map( ( channel ) => channel.toString( 16 ).padStart( 2, "0" ) ).join(
			""
		)
	}`
		.toUpperCase();

const stripeHex = ( column: number ) =>
	hexOf( [ column % columnsPerBand, Math.floor( column / columnsPerBand ) * bandStep, 90 ] );

const copiedText = ( hex: string ) => `Copied ${hex.toLowerCase()}`;

const withSession = async (
	name: string,
	browserArgs: string[],
	test: ( session: TestSession ) => Promise<void>
) => {
	const session = await openTestSession( "loupe.html", { browserArgs } );
	const timeout = setTimeout( () => {
		console.error( `timeout ${name}` );
		void session.close().finally( () => process.exit( 1 ) );
	}, 120_000 );
	try {
		await session.openPanel();
		await test( session );
		console.log( `pass ${name}` );
	} finally {
		clearTimeout( timeout );
		await session.close();
	}
};

const loupeTools = async ( session: TestSession ) => {
	const { page, inPanel, openStyleTools, settle } = session;
	const styleTools = await openStyleTools();

	const box = () =>
		inPanel<LoupeBox>( `
			const canvas = panel.querySelector( "canvas.loupe" );
			const rect = canvas.getBoundingClientRect();
			return {
				hidden: canvas.hidden,
				left: rect.left,
				top: rect.top,
				clientWidth: canvas.clientWidth,
				clientHeight: canvas.clientHeight,
				width: canvas.width,
				height: canvas.height
			};
		` );

	const waitForBox = ( isDone: ( current: LoupeBox ) => boolean ) => eventually( box, isDone );

	const toast = () => inPanel<string>( `return panel.querySelector( ".toast" ).textContent;` );

	const waitForToast = ( expected: string ) =>
		eventually( toast, ( text ) => text.includes( expected ) );

	const start = async () => {
		await page.keyboard.press( "i" );
		await settle();
		assert.equal(
			await eventually(
				() =>
					styleTools<string | null>(
						`return document.querySelector( "[aria-label='Tools'] button[aria-label='Pick color']" )?.getAttribute( "aria-pressed" ) ?? null;`
					),
				( value ) => value === "true"
			),
			"true",
			"I starts the loupe"
		);
	};

	const choose = async ( group: string, label: string ) => {
		await styleTools( `
			const group = await waitFor( () => document.querySelector( ${
			JSON.stringify( `[aria-label='${group}']` )
		} ) );
			[ ...group.querySelectorAll( "button" ) ].find( ( button ) => button.textContent.trim() === ${
			JSON.stringify( label )
		} ).click();
		` );
		await settle();
	};

	const setLoupe = async ( radius: number, zoom: number ) => {
		await choose( "Magnifier size", `${radius * 2 + 1} px` );
		await choose( "Zoom", `${zoom}×` );
	};

	const readFooter = ( radius: number, zoom: number ) =>
		inPanel<FooterReading>( `
			const radius = ${radius};
			const zoom = ${zoom};
			const size = ( radius * 2 + 1 ) * zoom;
			const canvas = panel.querySelector( "canvas.loupe" );
			const scale = canvas.width / canvas.clientWidth;
			const context = canvas.getContext( "2d" );
			const device = ( value ) => Math.round( value * scale );
			const pixel = ( x, y ) => [ ...context.getImageData( x, y, 1, 1 ).data.slice( 0, 3 ) ];
			const top = device( size );
			const height = device( size + ${footerHeight} ) - top;
			const hairline = Math.max( 1, Math.round( scale ) );
			const showsSwatch = size >= ${minimumSwatchWidth};
			const inkFrom = showsSwatch ? device( 28 ) : 0;
			const inkRows = [];
			for ( let y = top + hairline; y < top + height; y++ ) {
				const row = context.getImageData( inkFrom, y, device( size ) - inkFrom, 1 ).data;
				for ( let index = 0; index < row.length; index += 4 ) {
					if ( row[index] > 120 ) {
						inkRows.push( y );
						break;
					}
				}
			}
			return {
				surface: pixel( device( 6 ), device( size + 3 ) ),
				swatch: showsSwatch ? pixel( device( 18 ), device( size + 13.5 ) ) : null,
				center: pixel( device( ( radius + 0.5 ) * zoom ), device( ( radius + 0.5 ) * zoom ) ),
				inkMiddle: inkRows.length > 0 ? ( inkRows[0] + inkRows.at( -1 ) + 1 ) / 2 : null,
				expectedMiddle: top + hairline + ( height - hairline ) / 2
			};
		` );

	const cellCorners = ( radius: number, zoom: number ) =>
		inPanel<number[][]>( `
			const canvas = panel.querySelector( "canvas.loupe" );
			const scale = canvas.width / canvas.clientWidth;
			const context = canvas.getContext( "2d" );
			const device = ( value ) => Math.round( value * scale );
			const inset = Math.max( 2, Math.round( 2 * scale ) );
			const left = device( ( ${radius} + 1 ) * ${zoom} ) + inset;
			const right = device( ( ${radius} + 2 ) * ${zoom} ) - inset - 1;
			const top = device( ${radius} * ${zoom} ) + inset;
			const bottom = device( ( ${radius} + 1 ) * ${zoom} ) - inset - 1;
			return [ [ left, top ], [ right, top ], [ left, bottom ], [ right, bottom ] ].map(
				( [ x, y ] ) => [ ...context.getImageData( x, y, 1, 1 ).data.slice( 0, 3 ) ]
			);
		` );

	const checkSizes = async ( label: string ) => {
		await styleTools.view( "Colors" );
		await page.mouse.move( 200, 180 );
		for ( const radius of radii ) {
			for ( const zoom of zooms ) {
				const size = ( radius * 2 + 1 ) * zoom;
				await setLoupe( radius, zoom );
				await page.mouse.move( 201, 180 );
				await page.mouse.move( 200, 180 );
				const current = await waitForBox( ( reading ) =>
					!reading.hidden && reading.clientWidth === size
				);
				const name = `${label} radius ${radius} zoom ${zoom}`;
				assert.equal( current.clientWidth, size, `${name}: the grid is ${size}px wide` );
				assert.equal(
					current.clientHeight,
					size + footerHeight,
					`${name}: and the footer is ${footerHeight}px tall`
				);
				assert.ok(
					Math.abs(
						current.width / current.clientWidth - current.height / current.clientHeight
					) < 0.01,
					`${name}: the backing store is scaled the same both ways`
				);
				const corners = await cellCorners( radius, zoom );
				assert.ok(
					corners.every( ( corner ) => hexOf( corner ) === hexOf( corners[0] ?? [] ) ),
					`${name}: a magnified pixel is one square of one color (${
						corners.map( hexOf ).join( " " )
					})`
				);
				const footer = await readFooter( radius, zoom );
				assert.deepEqual(
					footer.surface,
					surfaceColor,
					`${name}: the footer is the surface`
				);
				if ( footer.swatch ) {
					assert.equal(
						hexOf( footer.swatch ),
						hexOf( footer.center ),
						`${name}: the swatch shows the center color`
					);
				}
				assert.ok(
					footer.inkMiddle !== null
						&& Math.abs( footer.inkMiddle - footer.expectedMiddle ) <= 1,
					`${name}: the hex is centered in the footer (${footer.inkMiddle} against ${footer.expectedMiddle})`
				);
			}
		}
		await setLoupe( 7, 10 );
	};

	const checkArrows = async ( label: string ) => {
		await page.mouse.move( stripeHome.x, stripeHome.y );
		await waitForBox( ( reading ) => !reading.hidden );
		const scale = await page.evaluate<number>( "window.devicePixelRatio" );
		const firstColumn = Math.floor( stripeHome.x * scale );
		await page.keyboard.press( "Enter" );
		assert.match(
			await waitForToast( copiedText( stripeHex( firstColumn ) ) ),
			new RegExp( copiedText( stripeHex( firstColumn ) ) ),
			`${label}: Enter picks the pixel under the pointer`
		);
		for ( let press = 1; press <= arrowPresses; press++ ) {
			await page.keyboard.press( "ArrowRight" );
			await page.keyboard.press( "Enter" );
			const expected = copiedText( stripeHex( firstColumn + press ) );
			assert.match(
				await waitForToast( expected ),
				new RegExp( expected ),
				`${label}: press ${press} moves exactly one device pixel`
			);
		}
		const marker = await inPanel<{ hidden: boolean; image: string }>( `
			const marker = panel.querySelector( ".loupeMarker" );
			return { hidden: marker.hidden, image: getComputedStyle( marker ).backgroundImage };
		` );
		assert.equal( marker.hidden, false, `${label}: the arrows show the marker` );
		assert.notEqual( marker.image, "none", `${label}: and the marker is drawn` );
		await page.mouse.move( stripeHome.x + 40, stripeHome.y );
		await page.mouse.move( stripeHome.x + 41, stripeHome.y );
		assert.equal(
			await inPanel<boolean>( `return panel.querySelector( ".loupeMarker" ).hidden;` ),
			true,
			`${label}: moving the mouse follows it again`
		);
	};

	return { styleTools, box, waitForBox, toast, waitForToast, start, checkSizes, checkArrows };
};

await withSession( "loupe", [], async ( session ) => {
	const { page, inPanel } = session;
	const loupe = await loupeTools( session );
	await loupe.start();
	await page.mouse.move( 200, 180, { steps: 3 } );

	const look = await inPanel<Record<string, string>>( `
		const style = getComputedStyle( panel.querySelector( "canvas.loupe" ) );
		return {
			radius: style.borderTopLeftRadius,
			width: style.borderTopWidth,
			color: style.borderTopColor,
			shadow: style.boxShadow
		};
	` );
	assert.deepEqual(
		look,
		{ radius: "12px", width: "1px", color: "rgb(53, 56, 69)", shadow: "none" },
		"the loupe uses the panel's window look"
	);

	await loupe.checkSizes( "scale 1" );
	await loupe.checkArrows( "scale 1" );

	await page.mouse.move( 200, 180 );
	await loupe.waitForBox( ( reading ) => !reading.hidden && reading.left === 200 + gap );
	await page.mouse.move( -5, 400 );
	assert.equal(
		( await loupe.waitForBox( ( reading ) => reading.hidden ) ).hidden,
		true,
		"the loupe goes away when the pointer leaves the page"
	);
	assert.equal(
		await inPanel<boolean>( `return panel.querySelector( ".loupeMarker" ).hidden;` ),
		true,
		"and so does its marker"
	);
	await page.mouse.move( 200, 180 );
	const back = await loupe.waitForBox( ( reading ) => !reading.hidden );
	assert.equal( back.left, 200 + gap, "it comes back next to the pointer" );

	await page.evaluate( "window.dispatchEvent( new FocusEvent( 'blur' ) )" );
	assert.equal(
		( await loupe.waitForBox( ( reading ) => reading.hidden ) ).hidden,
		true,
		"the loupe goes away when the page loses focus"
	);
	await page.mouse.move( 201, 180 );
	await loupe.waitForBox( ( reading ) => !reading.hidden );

	await page.keyboard.down( "Shift" );
	await page.waitForTimeout( 200 );
	await page.evaluate( "window.dispatchEvent( new FocusEvent( 'blur' ) )" );
	const afterLockedBlur = await loupe.waitForBox( ( reading ) => reading.hidden );
	await page.keyboard.up( "Shift" );
	assert.equal( afterLockedBlur.hidden, true, "losing focus while Shift aims hides it too" );
	assert.equal(
		await inPanel<boolean>( `return panel.pointerLockElement === null;` ),
		true,
		"and lets go of the pointer"
	);

	await page.mouse.move( 300, 470, { steps: 3 } );
	await loupe.waitForBox( ( reading ) => !reading.hidden );
	await inPanel( `
		window.loupeHiddenFrames = [];
		const until = performance.now() + 3000;
		const record = () => {
			const canvas = panel.querySelector( "canvas.loupe" );
			window.loupeHiddenFrames.push(
				canvas.hidden || getComputedStyle( canvas ).visibility === "hidden"
			);
			if ( performance.now() < until ) requestAnimationFrame( record );
		};
		requestAnimationFrame( record );
		return true;
	` );
	for ( let step = 0; step < 30; step++ ) {
		await page.mouse.move( 300 + ( step % 2 ), 470 );
		await page.waitForTimeout( 100 );
	}
	await page.waitForTimeout( 300 );
	const hiddenFrames = await inPanel<boolean[]>( `return window.loupeHiddenFrames;` );
	assert.ok( hiddenFrames.length > 60, `frames were recorded (${hiddenFrames.length})` );
	assert.equal(
		hiddenFrames.filter( Boolean ).length,
		0,
		"the loupe never blinks while snapshots are taken under it"
	);
	const cellColors = new Map<string, number>();
	for ( let jump = 0; jump < 300; jump++ ) {
		await page.mouse.move( 30 + ( jump * 37 ) % 540, 340 + ( jump * 53 ) % 260 );
		await page.waitForTimeout( 15 );
		if ( jump % 3 !== 0 ) continue;
		const cells = await inPanel<number[][]>( `
			await new Promise( ( resolve ) => requestAnimationFrame( () => requestAnimationFrame( resolve ) ) );
			const canvas = panel.querySelector( "canvas.loupe" );
			if ( canvas.hidden ) return [];
			const scale = canvas.width / canvas.clientWidth;
			const context = canvas.getContext( "2d" );
			const cells = [];
			for ( let row = 0; row < 15; row++ ) {
				for ( let column = 0; column < 15; column++ ) {
					const [ red, green, blue ] = context.getImageData(
						Math.round( ( column + 0.5 ) * 10 * scale ),
						Math.round( ( row + 0.5 ) * 10 * scale ),
						1,
						1
					).data;
					cells.push( [ red, green, blue ] );
				}
			}
			return cells;
		` );
		for ( const cell of cells ) {
			const hex = hexOf( cell );
			cellColors.set( hex, ( cellColors.get( hex ) ?? 0 ) + 1 );
		}
	}
	assert.deepEqual(
		[ ...cellColors.keys() ],
		[ solidHex ],
		`jumping across the frame, snapshots never hold the loupe itself (${
			JSON.stringify( [ ...cellColors ] )
		})`
	);
	for ( const [ x, y ] of [ [ 340, 520 ], [ 420, 580 ], [ 470, 600 ] ] as const ) {
		await page.mouse.click( 50, 50 );
		await loupe.waitForToast( copiedText( stripeHex( 50 ) ) );
		await page.mouse.move( x, y, { steps: 2 } );
		await page.waitForTimeout( 100 );
		await page.mouse.click( x, y );
		assert.match(
			await loupe.waitForToast( copiedText( solidHex ) ),
			new RegExp( copiedText( solidHex ) ),
			`a pick at ${x}, ${y} where the loupe was gets the page's color, not the loupe's`
		);
	}
} );

await withSession( "loupe at 1.5x", [ "--force-device-scale-factor=1.5" ], async ( session ) => {
	const loupe = await loupeTools( session );
	await loupe.start();
	await loupe.checkSizes( "scale 1.5" );
	await loupe.checkArrows( "scale 1.5" );
} );

await withSession( "loupe at 2x", [ "--force-device-scale-factor=2" ], async ( session ) => {
	const loupe = await loupeTools( session );
	await loupe.start();
	await loupe.checkArrows( "scale 2" );
} );
