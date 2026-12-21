import { knownScopes } from "../../core/page/pageMotion";

export type ScriptSample = { time: number; value: string | null };

export type ScriptTracks = Map<string, ScriptSample[]>;

export type ScriptDriver = { id: number; elements: Map<Element, ScriptTracks>; batches: number[] };

export const watchedAttributes = [
	"style",
	"transform",
	"d",
	"points",
	"cx",
	"cy",
	"r",
	"x",
	"y",
	"x1",
	"y1",
	"x2",
	"y2",
	"stroke-dashoffset",
	"opacity",
	"fill"
];

const windowMs = 1000;
const minimumChangesPerWindow = 8;
const idleStopMs = 3000;
export const historyMs = 10_000;
export const maxSamplesPerTrack = 600;
export const attributeTrackPrefix = "@";
const declarationPattern = /([\w-]+)\s*:\s*([^;]+)/g;

export const declarationsOf = ( style: string | null ) =>
	new Map(
		[ ...( style ?? "" ).matchAll( declarationPattern ) ].map( (
			[ , name = "", value = "" ]
		) => [
			name.trim(),
			value.trim()
		] )
	);

export const changedDeclarations = ( before: string | null, after: string | null ) => {
	const old = declarationsOf( before );
	const now = declarationsOf( after );
	return [ ...new Set( [ ...old.keys(), ...now.keys() ] ) ]
		.filter( ( name ) => old.get( name ) !== now.get( name ) )
		.map( ( name ): [ string, string | null ] => [ name, now.get( name ) ?? null ] );
};

export const pushScriptSample = ( track: ScriptSample[], sample: ScriptSample ) => {
	track.push( sample );
	const oldest = sample.time - historyMs;
	let drop = 0;
	while ( drop < track.length && ( track[drop]?.time ?? Infinity ) < oldest ) drop++;
	drop = Math.max( drop, track.length - maxSamplesPerTrack );
	if ( drop > 0 ) track.splice( 0, drop );
};

export const scriptSampleAt = ( track: ScriptSample[], time: number ) =>
	track.findLast( ( sample ) => sample.time <= time ) ?? track[0] ?? null;

export const propertyNameOf = ( track: string ) =>
	track.startsWith( attributeTrackPrefix ) ? track.slice( attributeTrackPrefix.length ) : track;

export const scriptSpanOf = ( driver: ScriptDriver ) => {
	let start = Infinity;
	let end = -Infinity;
	for ( const tracks of driver.elements.values() ) {
		for ( const track of tracks.values() ) {
			start = Math.min( start, track[0]?.time ?? Infinity );
			end = Math.max( end, track.at( -1 )?.time ?? -Infinity );
		}
	}
	return Number.isFinite( start ) ? { start, end } : { start: 0, end: 0 };
};

export const scriptValuesAt = ( driver: ScriptDriver, time: number ) =>
	new Map(
		[ ...driver.elements ].map( ( [ element, tracks ] ) => [
			element,
			new Map(
				[ ...tracks ].map( ( [ property, track ] ) => [
					property,
					scriptSampleAt( track, time )?.value ?? null
				] )
			)
		] )
	);

export const createScriptMotionWatch = ( isOurs: ( element: Element ) => boolean ) => {
	const drivers = new Set<ScriptDriver>();
	const driverOf = new WeakMap<Element, ScriptDriver>();
	let observed = new WeakSet<Node>();
	let observer: MutationObserver | null = null;
	let stopTimer: ReturnType<typeof setTimeout> | undefined;
	let nextId = 1;

	const changesOf = ( mutation: MutationRecord, element: Element ) => {
		const name = mutation.attributeName ?? "";
		if ( name === "style" ) {
			return changedDeclarations( mutation.oldValue, element.getAttribute( "style" ) );
		}
		if ( !( element instanceof SVGElement ) ) return [];
		return [
			[ `${attributeTrackPrefix}${name}`, element.getAttribute( name ) ] as [
				string,
				string | null
			]
		];
	};

	const liveDriverOf = ( element: Element ) => {
		const driver = driverOf.get( element );
		return driver && drivers.has( driver ) ? driver : null;
	};

	const driversFor = ( elements: Element[] ) => {
		const known = elements.map( liveDriverOf );
		const shared: ScriptDriver = known.find( ( driver ) => driver !== null )
			?? { id: nextId++, elements: new Map(), batches: [] };
		return new Map( elements.map( ( element, index ) => [ element, known[index] ?? shared ] ) );
	};

	const record = ( mutations: MutationRecord[] ) => {
		const time = performance.now();
		const touched = new Map<Element, [ string, string | null ][]>();
		for ( const mutation of mutations ) {
			const element = mutation.target;
			if ( !( element instanceof Element ) || isOurs( element ) ) continue;
			const changes = changesOf( mutation, element );
			if ( changes.length > 0 ) {
				touched.set( element, [ ...touched.get( element ) ?? [], ...changes ] );
			}
		}
		if ( touched.size === 0 ) return;
		const assigned = driversFor( [ ...touched.keys() ] );
		for ( const driver of new Set( assigned.values() ) ) {
			drivers.add( driver );
			driver.batches.push( time );
		}
		for ( const [ element, changes ] of touched ) {
			const driver = assigned.get( element );
			if ( !driver ) continue;
			driverOf.set( element, driver );
			const tracks = driver.elements.get( element ) ?? new Map<string, ScriptSample[]>();
			driver.elements.set( element, tracks );
			for ( const [ property, value ] of changes ) {
				const track = tracks.get( property ) ?? [];
				tracks.set( property, track );
				pushScriptSample( track, { time, value } );
			}
		}
	};

	const observeScopes = () => {
		observer ??= new MutationObserver( record );
		for ( const scope of knownScopes() ) {
			if ( observed.has( scope ) ) continue;
			observed.add( scope );
			observer.observe( scope, {
				subtree: true,
				attributes: true,
				attributeFilter: watchedAttributes,
				attributeOldValue: true
			} );
		}
	};

	const flush = () => {
		if ( observer ) record( observer.takeRecords() );
	};

	const discardPending = () => {
		observer?.takeRecords();
	};

	const stop = () => {
		clearTimeout( stopTimer );
		observer?.disconnect();
		observer = null;
		observed = new WeakSet();
		drivers.clear();
	};

	const prune = ( driver: ScriptDriver, isHeld: boolean ) => {
		const now = performance.now();
		if ( !isHeld ) driver.batches = driver.batches.filter( ( at ) => now - at <= windowMs );
		for ( const element of driver.elements.keys() ) {
			if ( !element.isConnected ) driver.elements.delete( element );
		}
		if ( driver.elements.size === 0 || ( driver.batches.length === 0 && !isHeld ) ) {
			drivers.delete( driver );
		}
	};

	const moving = ( isHeld: boolean ) => {
		observeScopes();
		clearTimeout( stopTimer );
		stopTimer = setTimeout( stop, idleStopMs );
		for ( const driver of drivers ) prune( driver, isHeld );
		return [ ...drivers ].filter( ( driver ) =>
			driver.batches.length >= minimumChangesPerWindow
		);
	};

	return { moving, stop, flush, discardPending };
};
