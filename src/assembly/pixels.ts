const bytesPerPixel: usize = 4;
const valuesPerSegment: usize = 4;
const bytesPerValue: usize = 4;
const pageSize: usize = 65536;
const verticalKind: i32 = 0;
const horizontalKind: i32 = 1;

let width: i32 = 0;
let height: i32 = 0;
let maxSegments: i32 = 0;
let inputPointer: usize = 0;
let verticalStrength: usize = 0;
let horizontalStrength: usize = 0;
let segmentPointer: usize = 0;

function alignUp ( value: usize ): usize {
	return ( value + 15 ) & ~15;
}

function ensureMemory ( end: usize ): void {
	const available = <usize> memory.size() * pageSize;
	if ( end <= available ) return;
	memory.grow( <i32> ( ( end - available + pageSize - 1 ) / pageSize ) );
}

export function prepare ( imageWidth: i32, imageHeight: i32, segmentCapacity: i32 ): usize {
	width = imageWidth;
	height = imageHeight;
	maxSegments = segmentCapacity;
	const pixels = <usize> width * <usize> height;
	inputPointer = alignUp( __heap_base );
	verticalStrength = alignUp( inputPointer + pixels * bytesPerPixel );
	horizontalStrength = alignUp( verticalStrength + pixels );
	segmentPointer = alignUp( horizontalStrength + pixels );
	ensureMemory( segmentPointer + <usize> maxSegments * valuesPerSegment * bytesPerValue );
	return inputPointer;
}

export function segmentsPointer (): usize {
	return segmentPointer;
}

function channel ( x: i32, y: i32, offset: usize ): i32 {
	return <i32> load<u8>(
		inputPointer + ( <usize> y * <usize> width + <usize> x ) * bytesPerPixel + offset
	);
}

function contrast ( x1: i32, y1: i32, x2: i32, y2: i32 ): i32 {
	let strongest: i32 = 0;
	for ( let offset: usize = 0; offset < 3; offset++ ) {
		const difference = abs<i32>( channel( x1, y1, offset ) - channel( x2, y2, offset ) );
		if ( difference > strongest ) strongest = difference;
	}
	return strongest;
}

function strengthAt ( map: usize, x: i32, y: i32 ): i32 {
	if ( x < 0 || y < 0 || x >= width || y >= height ) return 0;
	return <i32> load<u8>( map + <usize> y * <usize> width + <usize> x );
}

function measureStrength (): void {
	for ( let y: i32 = 0; y < height; y++ ) {
		for ( let x: i32 = 0; x < width; x++ ) {
			const index = <usize> y * <usize> width + <usize> x;
			store<u8>( verticalStrength + index, x === 0 ? 0 : contrast( x - 1, y, x, y ) );
			store<u8>( horizontalStrength + index, y === 0 ? 0 : contrast( x, y - 1, x, y ) );
		}
	}
}

function isVerticalEdge ( x: i32, y: i32, threshold: i32 ): bool {
	const strength = strengthAt( verticalStrength, x, y );
	return strength >= threshold
		&& strength >= strengthAt( verticalStrength, x - 1, y )
		&& strength > strengthAt( verticalStrength, x + 1, y );
}

function isHorizontalEdge ( x: i32, y: i32, threshold: i32 ): bool {
	const strength = strengthAt( horizontalStrength, x, y );
	return strength >= threshold
		&& strength >= strengthAt( horizontalStrength, x, y - 1 )
		&& strength > strengthAt( horizontalStrength, x, y + 1 );
}

let segmentCount: i32 = 0;

function addSegment ( kind: i32, position: i32, start: i32, end: i32 ): void {
	if ( segmentCount >= maxSegments ) return;
	const base = segmentPointer + <usize> segmentCount * valuesPerSegment * bytesPerValue;
	store<i32>( base, kind );
	store<i32>( base + bytesPerValue, position );
	store<i32>( base + 2 * bytesPerValue, start );
	store<i32>( base + 3 * bytesPerValue, end );
	segmentCount++;
}

function collectVertical ( threshold: i32, minRun: i32 ): void {
	for ( let x: i32 = 1; x < width; x++ ) {
		let runStart: i32 = -1;
		for ( let y: i32 = 0; y <= height; y++ ) {
			const isEdge = y < height && isVerticalEdge( x, y, threshold );
			if ( isEdge && runStart < 0 ) runStart = y;
			if ( !isEdge && runStart >= 0 ) {
				if ( y - runStart >= minRun ) addSegment( verticalKind, x, runStart, y );
				runStart = -1;
			}
		}
	}
}

function collectHorizontal ( threshold: i32, minRun: i32 ): void {
	for ( let y: i32 = 1; y < height; y++ ) {
		let runStart: i32 = -1;
		for ( let x: i32 = 0; x <= width; x++ ) {
			const isEdge = x < width && isHorizontalEdge( x, y, threshold );
			if ( isEdge && runStart < 0 ) runStart = x;
			if ( !isEdge && runStart >= 0 ) {
				if ( x - runStart >= minRun ) addSegment( horizontalKind, y, runStart, x );
				runStart = -1;
			}
		}
	}
}

export function detectEdges ( threshold: i32, minRun: i32 ): i32 {
	segmentCount = 0;
	measureStrength();
	collectVertical( threshold, minRun );
	collectHorizontal( threshold, minRun );
	return segmentCount;
}
