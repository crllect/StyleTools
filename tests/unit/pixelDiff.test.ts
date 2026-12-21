import { describe, expect, test } from "bun:test";
import type { Pixels, Region } from "../../src/library/pixelDiff";
import { channelTolerance, diffPixels, maskColor, outlineWidthOf, paintDifference, regionCell } from "../../src/library/pixelDiff";

const pixelsOf = (
	width: number,
	height: number,
	colorAt: ( x: number, y: number ) => number[]
) => {
	const data = new Uint8ClampedArray( width * height * 4 );
	for ( let y = 0; y < height; y++ ) {
		for ( let x = 0; x < width; x++ ) data.set( colorAt( x, y ), ( y * width + x ) * 4 );
	}
	return { width, height, data };
};

const pixelAt = ( painted: Uint8ClampedArray, width: number, x: number, y: number ) => [
	...painted.subarray( ( y * width + x ) * 4, ( y * width + x ) * 4 + 4 )
];

describe("paintDifference", () => {
	const before = pixelsOf( 6, 4, () => [ 30, 60, 90, 255 ] );
	const after = pixelsOf(
		6,
		5,
		( x, y ) => ( x >= 2 && x < 4 && y < 2 ? [ 200, 10, 10, 255 ] : [ 30, 60, 90, 255 ] )
	);
	const diff = diffPixels( before, after );
	const painted = paintDifference( after, diff );

	test("paints changed pixels in the mask color", () => {
		expect( pixelAt( painted, diff.width, 2, 0 ) ).toEqual( [ ...maskColor ] );
		expect( pixelAt( painted, diff.width, 3, 1 ) ).toEqual( [ ...maskColor ] );
	});

	test("paints unchanged pixels as faint gray from the newer image", () => {
		expect( pixelAt( painted, diff.width, 0, 0 ) ).toEqual( [ 60, 60, 60, 90 ] );
		expect( pixelAt( painted, diff.width, 5, 3 ) ).toEqual( [ 60, 60, 60, 90 ] );
	});

	test("rows only the newer image has count as changed", () => {
		expect( diff.height ).toBe( 5 );
		expect( pixelAt( painted, diff.width, 0, 4 ) ).toEqual( [ ...maskColor ] );
		expect( diff.regions ).toEqual( [ { left: 0, top: 0, width: 6, height: 5 } ] );
	});

	test("leaves pixels outside the newer image transparent", () => {
		const taller = pixelsOf( 4, 6, () => [ 0, 0, 0, 255 ] );
		const shorter = pixelsOf( 4, 6, () => [ 0, 0, 0, 255 ] );
		const sameDiff = diffPixels( taller, shorter );
		const clipped = paintDifference( { ...shorter, height: 3 }, sameDiff );
		expect( pixelAt( clipped, 4, 1, 5 ) ).toEqual( [ 0, 0, 0, 0 ] );
		expect( pixelAt( clipped, 4, 1, 1 ) ).toEqual( [ 0, 0, 0, 90 ] );
	});

	test("covers the whole compared area", () => {
		expect( painted.length ).toBe( diff.width * diff.height * 4 );
	});
});

describe("outlineWidthOf", () => {
	test("grows with the image and never drops under 2px", () => {
		expect( outlineWidthOf( 300 ) ).toBe( 2 );
		expect( outlineWidthOf( 2400 ) ).toBe( 4 );
	});
});

type PreviousDiff = {
	width: number;
	height: number;
	mask: Uint8Array;
	regions: Region[];
	changed: number;
};

const previousPixelChanged = ( before: Pixels, after: Pixels, x: number, y: number ) => {
	if ( x >= before.width || y >= before.height || x >= after.width || y >= after.height ) {
		return true;
	}
	const first = ( y * before.width + x ) * 4;
	const second = ( y * after.width + x ) * 4;
	for ( let channel = 0; channel < 4; channel++ ) {
		const difference = Math.abs(
			( before.data[first + channel] ?? 0 ) - ( after.data[second + channel] ?? 0 )
		);
		if ( difference > channelTolerance ) return true;
	}
	return false;
};

type PreviousBounds = { left: number; top: number; right: number; bottom: number };

const previousGrow = ( bounds: PreviousBounds | undefined, x: number, y: number ): PreviousBounds =>
	bounds
		? {
			left: Math.min( bounds.left, x ),
			top: Math.min( bounds.top, y ),
			right: Math.max( bounds.right, x ),
			bottom: Math.max( bounds.bottom, y )
		}
		: { left: x, top: y, right: x, bottom: y };

const previousComponentsOf = ( cells: Uint8Array, columns: number, rows: number ) => {
	const labels = new Int32Array( cells.length ).fill( -1 );
	const groups: number[][] = [];
	for ( let start = 0; start < cells.length; start++ ) {
		if ( !cells[start] || labels[start] !== -1 ) continue;
		const label = groups.length;
		const members: number[] = [];
		const stack = [ start ];
		labels[start] = label;
		while ( stack.length > 0 ) {
			const cell = stack.pop() ?? 0;
			members.push( cell );
			const column = cell % columns;
			const row = Math.floor( cell / columns );
			for ( let dy = -2; dy <= 2; dy++ ) {
				for ( let dx = -2; dx <= 2; dx++ ) {
					const x = column + dx;
					const y = row + dy;
					if ( x < 0 || y < 0 || x >= columns || y >= rows ) continue;
					const next = y * columns + x;
					if ( cells[next] && labels[next] === -1 ) {
						labels[next] = label;
						stack.push( next );
					}
				}
			}
		}
		groups.push( members );
	}
	return groups;
};

const previousDiffPixels = ( before: Pixels, after: Pixels ): PreviousDiff => {
	const width = Math.max( before.width, after.width );
	const height = Math.max( before.height, after.height );
	const columns = Math.ceil( width / regionCell );
	const rows = Math.ceil( height / regionCell );
	const mask = new Uint8Array( width * height );
	const cells = new Uint8Array( columns * rows );
	const cellBounds: (PreviousBounds | undefined)[] = [];
	let changed = 0;
	for ( let y = 0; y < height; y++ ) {
		for ( let x = 0; x < width; x++ ) {
			if ( !previousPixelChanged( before, after, x, y ) ) continue;
			mask[y * width + x] = 1;
			changed++;
			const cell = Math.floor( y / regionCell ) * columns + Math.floor( x / regionCell );
			cells[cell] = 1;
			cellBounds[cell] = previousGrow( cellBounds[cell], x, y );
		}
	}
	const regions = previousComponentsOf( cells, columns, rows ).map( ( members ) => {
		const bounds = members.reduce<PreviousBounds | undefined>( ( total, cell ) => {
			const own = cellBounds[cell];
			if ( !own ) return total;
			return previousGrow( previousGrow( total, own.left, own.top ), own.right, own.bottom );
		}, undefined ) ?? { left: 0, top: 0, right: 0, bottom: 0 };
		return {
			left: bounds.left,
			top: bounds.top,
			width: bounds.right - bounds.left + 1,
			height: bounds.bottom - bounds.top + 1
		};
	} );
	return { width, height, mask, regions, changed };
};

const previousPaintDifference = ( after: Pixels, diff: PreviousDiff ) => {
	const painted = new Uint8ClampedArray( diff.width * diff.height * 4 );
	for ( let y = 0; y < diff.height; y++ ) {
		for ( let x = 0; x < diff.width; x++ ) {
			const target = ( y * diff.width + x ) * 4;
			if ( diff.mask[y * diff.width + x] ) {
				painted.set( maskColor, target );
				continue;
			}
			if ( x >= after.width || y >= after.height ) continue;
			const source = ( y * after.width + x ) * 4;
			const gray = ( ( after
				.data[source] ?? 0 ) + ( after
					.data[source + 1] ?? 0 ) + ( after
					.data[source + 2] ?? 0 ) ) / 3;
			painted.set( [ gray, gray, gray, 90 ], target );
		}
	}
	return painted;
};

const seededRandom = ( seed: number ) => {
	let state = seed;
	return () => {
		state = ( state * 1664525 + 1013904223 ) % 4294967296;
		return state / 4294967296;
	};
};

const noisePixelsOf = ( width: number, height: number, random: () => number ): Pixels => {
	const data = new Uint8ClampedArray( width * height * 4 );
	for ( let index = 0; index < data.length; index++ ) {
		data[index] = Math.floor( random() * 256 );
	}
	return { width, height, data };
};

describe("diffPixels matches the previous implementation", () => {
	const fixtures: [ string, Pixels, Pixels ][] = [
		[
			"identical images",
			pixelsOf( 40, 30, ( x, y ) => [ x * 6, y * 8, 100, 255 ] ),
			pixelsOf( 40, 30, ( x, y ) => [ x * 6, y * 8, 100, 255 ] )
		],
		[
			"a changed block",
			pixelsOf( 80, 60, () => [ 20, 30, 40, 255 ] ),
			pixelsOf(
				80,
				60,
				(
					x,
					y
				) => ( x >= 10 && x < 30 && y >= 12 && y < 20
					? [ 220, 0, 0, 255 ]
					: [ 20, 30, 40, 255 ] )
			)
		],
		[
			"a wider and taller newer image",
			pixelsOf( 25, 20, ( x, y ) => [ x, y, 50, 255 ] ),
			pixelsOf( 33, 41, ( x, y ) => [ x, y, 50, 255 ] )
		],
		[
			"a smaller newer image",
			pixelsOf( 33, 41, ( x, y ) => [ x, y, 50, 255 ] ),
			pixelsOf( 25, 20, ( x, y ) => [ x, y, 50, 255 ] )
		]
	];
	for ( let seed = 1; seed <= 20; seed++ ) {
		const random = seededRandom( seed );
		const width = 1 + Math.floor( random() * 120 );
		const height = 1 + Math.floor( random() * 90 );
		const before = noisePixelsOf( width, height, random );
		const after = noisePixelsOf(
			1 + Math.floor( random() * 130 ),
			1 + Math.floor( random() * 100 ),
			random
		);
		fixtures.push( [ `random fixture ${seed}`, before, after ] );
	}
	for ( const [ name, before, after ] of fixtures ) {
		test( name, () => {
			const previous = previousDiffPixels( before, after );
			const current = diffPixels( before, after );
			expect( current.width ).toBe( previous.width );
			expect( current.height ).toBe( previous.height );
			expect( current.changed ).toBe( previous.changed );
			expect( [ ...current.mask ] ).toEqual( [ ...previous.mask ] );
			expect( current.regions ).toEqual( previous.regions );
			expect( [ ...paintDifference( after, current ) ] ).toEqual( [
				...previousPaintDifference( after, previous )
			] );
		} );
	}
});
