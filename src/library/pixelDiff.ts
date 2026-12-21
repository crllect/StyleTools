import type { PixelRegion } from "../shared/engineJobs";

export type Pixels = { width: number; height: number; data: Uint8ClampedArray };

export type Region = PixelRegion;

export type PixelDiff = {
	width: number;
	height: number;
	mask: Uint8Array;
	regions: Region[];
	changed: number;
};

export const channelTolerance = 16;
export const regionCell = 8;
export const maskColor = [ 255, 80, 64, 170 ] as const;
export const outlineColor = "#ff7b72";
const joinedGapCells = 1;
const unchangedAlpha = 90;

const pixelChanged = ( before: Pixels, after: Pixels, x: number, y: number ) => {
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

type CellBounds = {
	left: Int32Array;
	top: Int32Array;
	right: Int32Array;
	bottom: Int32Array;
};

const cellBoundsOf = ( count: number ): CellBounds => ( {
	left: new Int32Array( count ),
	top: new Int32Array( count ),
	right: new Int32Array( count ),
	bottom: new Int32Array( count )
} );

const growCell = ( bounds: CellBounds, cell: number, x: number, y: number, isFirst: boolean ) => {
	if ( isFirst ) {
		bounds.left[cell] = x;
		bounds.top[cell] = y;
		bounds.right[cell] = x;
		bounds.bottom[cell] = y;
		return;
	}
	bounds.left[cell] = Math.min( bounds.left[cell] ?? x, x );
	bounds.top[cell] = Math.min( bounds.top[cell] ?? y, y );
	bounds.right[cell] = Math.max( bounds.right[cell] ?? x, x );
	bounds.bottom[cell] = Math.max( bounds.bottom[cell] ?? y, y );
};

const regionOf = ( members: number[], bounds: CellBounds ): Region => {
	let left = Number.POSITIVE_INFINITY;
	let top = Number.POSITIVE_INFINITY;
	let right = Number.NEGATIVE_INFINITY;
	let bottom = Number.NEGATIVE_INFINITY;
	for ( const cell of members ) {
		left = Math.min( left, bounds.left[cell] ?? left );
		top = Math.min( top, bounds.top[cell] ?? top );
		right = Math.max( right, bounds.right[cell] ?? right );
		bottom = Math.max( bottom, bounds.bottom[cell] ?? bottom );
	}
	return { left, top, width: right - left + 1, height: bottom - top + 1 };
};

const componentsOf = ( cells: Uint8Array, columns: number, rows: number ) => {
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
			for ( let dy = -1 - joinedGapCells; dy <= 1 + joinedGapCells; dy++ ) {
				for ( let dx = -1 - joinedGapCells; dx <= 1 + joinedGapCells; dx++ ) {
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

export const diffPixels = ( before: Pixels, after: Pixels ): PixelDiff => {
	const width = Math.max( before.width, after.width );
	const height = Math.max( before.height, after.height );
	const columns = Math.ceil( width / regionCell );
	const rows = Math.ceil( height / regionCell );
	const mask = new Uint8Array( width * height );
	const cells = new Uint8Array( columns * rows );
	const bounds = cellBoundsOf( columns * rows );
	let changed = 0;
	for ( let y = 0; y < height; y++ ) {
		const cellRow = Math.floor( y / regionCell ) * columns;
		for ( let x = 0; x < width; x++ ) {
			if ( !pixelChanged( before, after, x, y ) ) continue;
			mask[y * width + x] = 1;
			changed++;
			const cell = cellRow + Math.floor( x / regionCell );
			growCell( bounds, cell, x, y, cells[cell] === 0 );
			cells[cell] = 1;
		}
	}
	const regions = componentsOf( cells, columns, rows ).map( ( members ) =>
		regionOf( members, bounds )
	);
	return { width, height, mask, regions, changed };
};

const grayAt = ( { data }: Pixels, index: number ) =>
	( ( data[index] ?? 0 ) + ( data[index + 1] ?? 0 ) + ( data[index + 2] ?? 0 ) ) / 3;

export const paintDifference = ( after: Pixels, { width, height, mask }: PixelDiff ) => {
	const painted = new Uint8ClampedArray( width * height * 4 );
	for ( let y = 0; y < height; y++ ) {
		for ( let x = 0; x < width; x++ ) {
			const target = ( y * width + x ) * 4;
			if ( mask[y * width + x] ) {
				painted.set( maskColor, target );
				continue;
			}
			if ( x >= after.width || y >= after.height ) continue;
			const gray = grayAt( after, ( y * after.width + x ) * 4 );
			painted[target] = gray;
			painted[target + 1] = gray;
			painted[target + 2] = gray;
			painted[target + 3] = unchangedAlpha;
		}
	}
	return painted;
};

export const outlineWidthOf = ( width: number ) => Math.max( 2, Math.round( width / 600 ) );
