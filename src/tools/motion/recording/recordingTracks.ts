export type Sample = { time: number; value: number | null; isRunning: boolean };

export type Marker = { time: number; kind: string };

export const lineToleranceMs = 0.5;
export const maxDrawnMarkers = 400;

const liesOnLine = ( first: Sample, middle: Sample, last: Sample ) => {
	if ( first.isRunning !== middle.isRunning || middle.isRunning !== last.isRunning ) return false;
	if ( first.value === null || middle.value === null || last.value === null ) {
		return first.value === null && middle.value === null && last.value === null;
	}
	if ( last.time <= first.time || middle.value < first.value || last.value < middle.value ) {
		return false;
	}
	const share = ( middle.time - first.time ) / ( last.time - first.time );
	const expected = first.value + ( last.value - first.value ) * share;
	return Math.abs( expected - middle.value ) <= lineToleranceMs;
};

export const pushSample = ( track: Sample[], sample: Sample ) => {
	const first = track.at( -2 );
	const middle = track.at( -1 );
	if ( first && middle && liesOnLine( first, middle, sample ) ) track[track.length - 1] = sample;
	else track.push( sample );
};

export const latestIndexAt = <Entry extends { time: number }>( track: Entry[], time: number ) => {
	let low = 0;
	let high = track.length - 1;
	if ( high < 0 || ( track[0]?.time ?? Infinity ) > time ) return -1;
	while ( low < high ) {
		const middle = Math.ceil( ( low + high ) / 2 );
		if ( ( track[middle]?.time ?? Infinity ) <= time ) low = middle;
		else high = middle - 1;
	}
	return low;
};

export const latestAt = <Entry extends { time: number }>( track: Entry[], time: number ) =>
	track[latestIndexAt( track, time )] ?? null;

export const valueAt = ( track: Sample[], time: number ): Sample | null => {
	const index = latestIndexAt( track, time );
	const before = track[index];
	const after = track[index + 1];
	if ( !before || before.value === null ) return before ?? null;
	if ( !after || after.value === null || after.time === before.time ) return before;
	const share = ( time - before.time ) / ( after.time - before.time );
	if ( after.value < before.value ) return share < 0.5 ? before : after;
	return { ...before, value: before.value + ( after.value - before.value ) * share };
};

export const bucketMarkers = ( markers: Marker[], duration: number, buckets = maxDrawnMarkers ) => {
	const width = duration / buckets;
	if ( !( width > 0 ) ) return markers.slice( 0, buckets );
	const seen = new Set<string>();
	return markers.filter( ( marker ) => {
		const key = `${Math.floor( marker.time / width )}:${marker.kind}`;
		if ( seen.has( key ) ) return false;
		seen.add( key );
		return true;
	} );
};

export const sameElements = ( first: readonly Element[], second: readonly Element[] ) =>
	first.length === second.length
	&& first.every( ( element, index ) => element === second[index] );
