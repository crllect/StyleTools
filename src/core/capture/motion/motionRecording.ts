import { motionTraceMarker } from "../../../shared/motion/motionSources";
import type { Point } from "../../overlay/geometry";
import { flatChildrenOf, flatElementsOf, flatParentOf } from "../markup/flatTree";

export const sampledProperties = [
	"display",
	"visibility",
	"opacity",
	"transform",
	"transform-origin",
	"transform-box",
	"translate",
	"rotate",
	"scale",
	"filter",
	"clip-path",
	"color",
	"background-color",
	"fill",
	"fill-opacity",
	"stroke",
	"stroke-opacity",
	"stroke-width",
	"stroke-dasharray",
	"stroke-dashoffset",
	"width",
	"height",
	"left",
	"top",
	"d",
	"cx",
	"cy",
	"r",
	"x",
	"y"
];

const maxElements = 1000;
const maxGhosts = 200;
const maxPointerElements = 100;
const minLivingFrames = 2;
const snapshotRefreshMs = 250;
const frameMs = 16;
const maxRecordingMs = 24_000;
const quietMs = 1000;
const minLoopMs = 400;
const plateauMs = 50;
const maxMissingFrames = 30;
const absoluteTolerance = 0.03;
const relativeTolerance = 0.04;
const displayIndex = sampledProperties.indexOf( "display" );

export const numbersIn = /-?\d*\.?\d+(?:e-?\d+)?/g;

export type MotionSample = { time: number; value: string };

export type StyleSnapshot = ReadonlyMap<string, string>;

export type LifeSpan = { bornAt: number; diedAt: number | null };

export type Lifetime = { spans: LifeSpan[]; display: string };

export type Ghost = { element: Element; parent: Element; nextSibling: Node | null; diedAt: number };

export type PointerFrame = {
	time: number;
	pointer: Point;
	own: Point;
	parent: Point;
	inline: Readonly<Record<string, string>>;
};

export type MotionRecording = {
	root: Element;
	duration: number;
	loops: boolean;
	tracks: Map<Element, Map<string, MotionSample[]>>;
	lifetimes: Map<Element, Lifetime>;
	ghosts: Ghost[];
	snapshots: Map<Element, StyleSnapshot>;
	pointerFrames: Map<Element, PointerFrame[]>;
};

export type RecordingOptions = { onProgress?: ( elapsedMs: number ) => void };

type Entry = {
	element: Element;
	isOriginal: boolean;
	spans: LifeSpan[];
	frames: number;
	first: string[];
	latest: string[];
	samples: MotionSample[][];
	pointerFrames: PointerFrame[] | null;
};

const isCloseInterval = ( interval: number, other: number ) =>
	Math.abs( interval - other ) <= Math.max( 50, interval * 0.05 );

export const createLoopWatch = () => {
	let leftAt: number | null = null;
	let backAt: number | null = null;
	let stretchAt: number | null = null;
	let inStretch = false;
	let previousInterval: number | null = null;
	const note = (
		time: number,
		hasLeft: boolean,
		isAtStart: boolean,
		hasBirth = false
	) => {
		if ( leftAt === null ) {
			if ( hasLeft ) leftAt = time;
			return null;
		}
		if ( hasBirth ) {
			if ( !isAtStart ) {
				inStretch = false;
				return null;
			}
			if ( time < minLoopMs || inStretch ) return null;
			inStretch = true;
			if ( stretchAt === null ) {
				stretchAt = time;
				backAt ??= time;
				return null;
			}
			const interval = time - stretchAt;
			stretchAt = time;
			if ( previousInterval !== null && isCloseInterval( interval, previousInterval ) ) {
				return interval;
			}
			previousInterval = interval;
			return null;
		}
		if ( backAt === null ) {
			if ( !isAtStart || time < minLoopMs ) return null;
			if ( leftAt <= plateauMs ) return time;
			backAt = time;
			return null;
		}
		if ( isAtStart ) return time >= backAt * 2 ? backAt : null;
		const period = time - leftAt;
		const returnedAt = backAt;
		backAt = null;
		return period >= returnedAt ? period : null;
	};
	return { note, pending: () => previousInterval ?? backAt };
};

const truncateAfter = ( entries: Entry[], end: number ) => {
	for ( const entry of entries ) {
		entry.samples.forEach( ( samples, index ) => {
			while ( ( samples.at( -1 )?.time ?? 0 ) > end ) samples.pop();
			entry.latest[index] = samples.at( -1 )?.value ?? entry.first[index] ?? "";
		} );
		entry.spans = entry.spans.filter( ( { bornAt } ) => bornAt <= end );
		const last = entry.spans.at( -1 );
		if ( last && last.diedAt !== null && last.diedAt > end ) last.diedAt = null;
		entry.pointerFrames = entry.pointerFrames?.filter( ( { time } ) => time <= end ) ?? null;
	}
};

type Removal = { element: Element; parent: Element; nextSibling: Node | null };

const nextFrame = () => new Promise<number>( ( resolve ) => requestAnimationFrame( resolve ) );

const isClose = ( value: string, other: string ) => {
	if ( value === other ) return true;
	if ( value.replace( numbersIn, "#" ) !== other.replace( numbersIn, "#" ) ) return false;
	const otherNumbers = other.match( numbersIn ) ?? [];
	return ( value.match( numbersIn ) ?? [] ).every( ( number, index ) => {
		const a = Number( number );
		const b = Number( otherNumbers[index] );
		return Math.abs( a - b ) <= absoluteTolerance + Math.abs( a ) * relativeTolerance;
	} );
};

type Step = { tag: string; className: string; index: number };

const pathOf = ( element: Element ) => {
	const steps: Step[] = [];
	for (
		let current: Element = element, parent = flatParentOf( current );
		parent;
		current = parent, parent = flatParentOf( current )
	) {
		steps.unshift( {
			tag: current.localName,
			className: current.getAttribute( "class" ) ?? "",
			index: flatChildrenOf( parent ).indexOf( current )
		} );
	}
	return steps;
};

const matchesStep = ( element: Element | undefined, step: Step ) =>
	element?.localName === step.tag && ( element.getAttribute( "class" ) ?? "" ) === step.className;

const resolvePath = ( steps: Step[] ) => {
	let current: Element | undefined = document.documentElement;
	for ( const step of steps ) {
		const children: Element[] = current ? flatChildrenOf( current ) : [];
		const atIndex = children[step.index];
		current = matchesStep( atIndex, step )
			? atIndex
			: children.find( ( child ) => matchesStep( child, step ) );
		if ( !current ) return null;
	}
	return current ?? null;
};

const elementsWithin = flatElementsOf;

const shapeOf = ( elements: Element[] ) =>
	elements.map( ( element ) => element.localName ).join( " " );

const isTwin = ( removed: Element, added: Element ) =>
	removed.localName === added.localName
	&& removed.getAttribute( "class" ) === added.getAttribute( "class" )
	&& shapeOf( elementsWithin( removed ) ) === shapeOf( elementsWithin( added ) );

const valuesOf = ( element: Element ) => {
	const style = getComputedStyle( element );
	return sampledProperties.map( ( property ) => style.getPropertyValue( property ) );
};

const snapshotOf = ( element: Element ): StyleSnapshot => {
	const style = getComputedStyle( element );
	return new Map(
		[ ...style ].map( ( property ) => [ property, style.getPropertyValue( property ) ] )
	);
};

const inlineProperties = [ "transform", "translate", "rotate", "left", "top" ];

const matrixTextOf = ( transform: string ) => {
	try {
		const { a, b, c, d, e, f, is2D } = new DOMMatrixReadOnly( transform );
		return is2D ? `matrix(${a}, ${b}, ${c}, ${d}, ${e}, ${f})` : null;
	} catch {
		return null;
	}
};

const inlineValuesOf = ( element: Element ) => {
	const values: Record<string, string> = {};
	if ( !( element instanceof HTMLElement || element instanceof SVGElement ) ) return values;
	for ( const property of inlineProperties ) {
		const value = ( element.style.getPropertyValue( property ) ?? "" ).trim();
		const normalized = property === "transform" && value ? matrixTextOf( value ) : value;
		if ( normalized ) values[property] = normalized;
	}
	return values;
};

const centerOf = ( element: Element ): Point => {
	const { left, top, width, height } = element.getBoundingClientRect();
	return { x: left + width / 2, y: top + height / 2 };
};

const isAlive = ( entry: Entry ) => entry.spans.at( -1 )?.diedAt === null;

const bornAtOf = ( entry: Entry ) => entry.spans.at( -1 )?.bornAt ?? 0;

const topLevelOf = ( elements: Element[] ) =>
	elements.filter( ( element ) =>
		!elements.some( ( other ) => other !== element && other.contains( element ) )
	);

const createPointerWatch = () => {
	let pointer: Point | null = null;
	const listeners = new AbortController();
	const options = { capture: true, passive: true, signal: listeners.signal };
	window.addEventListener( "pointermove", ( event ) => {
		if ( event.isTrusted ) pointer = { x: event.clientX, y: event.clientY };
	}, options );
	window.addEventListener( "touchmove", ( event ) => {
		const touch = event.touches[0];
		if ( event.isTrusted && touch ) pointer = { x: touch.clientX, y: touch.clientY };
	}, options );
	return { current: () => pointer, stop: () => listeners.abort() };
};

export const recordMotion = async (
	element: Element,
	{ onProgress }: RecordingOptions = {}
): Promise<MotionRecording | null> => {
	const path = pathOf( element );
	let root = element;
	root.setAttribute( motionTraceMarker, "" );
	const entries: Entry[] = [];
	const entryOf = new Map<Element, Entry>();
	const snapshots = new Map<Element, StyleSnapshot>();
	const ghosts = new Map<Element, Ghost>();
	const pendingRecords: MutationRecord[] = [];
	const observer = new MutationObserver( ( records ) => pendingRecords.push( ...records ) );
	const observed = { childList: true, subtree: true };
	const pointer = createPointerWatch();
	let missingFrames = 0;
	let snapshotCursor = 0;
	let hasDiverged = false;
	let hasBirth = false;

	const track = ( tracked: Element, time: number, isOriginal: boolean ) => {
		if ( entries.length >= maxElements || entryOf.has( tracked ) ) return;
		const values = valuesOf( tracked );
		const entry: Entry = {
			element: tracked,
			isOriginal,
			spans: [ { bornAt: time, diedAt: null } ],
			frames: 1,
			first: values,
			latest: [ ...values ],
			samples: values.map( ( value ) => [ { time, value } ] ),
			pointerFrames: entries.length < maxPointerElements ? [] : null
		};
		entries.push( entry );
		entryOf.set( tracked, entry );
		snapshots.set( tracked, snapshotOf( tracked ) );
	};

	const forget = ( entry: Entry ) => {
		entries.splice( entries.indexOf( entry ), 1 );
		entryOf.delete( entry.element );
		snapshots.delete( entry.element );
	};

	const remap = ( from: Element, to: Element | undefined ) => {
		const entry = entryOf.get( from );
		if ( !entry || !to ) return;
		entryOf.delete( from );
		entry.element = to;
		entryOf.set( to, entry );
		const ghost = ghosts.get( from );
		ghosts.delete( from );
		if ( ghost ) ghosts.set( to, { ...ghost, element: to } );
		const snapshot = snapshots.get( from );
		snapshots.delete( from );
		if ( snapshot ) snapshots.set( to, snapshot );
	};

	const follow = () => {
		if ( root.isConnected ) return true;
		const replacement = resolvePath( path );
		const previous = elementsWithin( root );
		const next = replacement ? elementsWithin( replacement ) : [];
		if ( !replacement || shapeOf( previous ) !== shapeOf( next ) ) {
			missingFrames++;
			return false;
		}
		previous.forEach( ( old, index ) => remap( old, next[index] ) );
		observer.disconnect();
		pendingRecords.length = 0;
		root = replacement;
		root.setAttribute( motionTraceMarker, "" );
		observer.observe( root, observed );
		missingFrames = 0;
		return true;
	};

	const removalsOf = ( records: MutationRecord[] ) => {
		const removals = new Map<Element, Removal>();
		for ( const record of records ) {
			if ( !( record.target instanceof Element ) ) continue;
			for ( const node of record.removedNodes ) {
				if ( !( node instanceof Element ) || !entryOf.has( node ) ) continue;
				removals.set( node, {
					element: node,
					parent: record.target,
					nextSibling: record.nextSibling
				} );
			}
		}
		return [ ...removals.values() ].filter( ( { element: removed } ) =>
			!root.contains( removed )
		);
	};

	const isNewOrDead = ( node: Element ) => {
		const entry = entryOf.get( node );
		return !entry || !isAlive( entry );
	};

	const additionsOf = ( records: MutationRecord[] ) =>
		topLevelOf( [
			...new Set(
				records.flatMap( ( record ) =>
					[ ...record.addedNodes ].filter( ( node ): node is Element =>
						node instanceof Element && root.contains( node ) && isNewOrDead( node )
					)
				)
			)
		] );

	const bury = ( { element: removed, parent, nextSibling }: Removal, time: number ) => {
		const buried = elementsWithin( removed ).flatMap( ( inside ) => {
			const entry = entryOf.get( inside );
			return entry && isAlive( entry ) ? [ entry ] : [];
		} );
		const top = entryOf.get( removed );
		if ( !top || !isAlive( top ) ) return;
		if ( top.frames < minLivingFrames && !top.isOriginal && top.spans.length === 1 ) {
			buried.forEach( forget );
			return;
		}
		buried.forEach( ( entry ) => {
			const span = entry.spans.at( -1 );
			if ( span ) span.diedAt = time;
		} );
		hasDiverged = true;
		if ( ghosts.has( removed ) || ghosts.size < maxGhosts ) {
			ghosts.set( removed, { element: removed, parent, nextSibling, diedAt: time } );
		}
	};

	const revive = ( added: Element, time: number ) => {
		hasBirth = true;
		for ( const inside of elementsWithin( added ) ) {
			const entry = entryOf.get( inside );
			if ( !entry ) track( inside, time, false );
			else if ( !isAlive( entry ) ) {
				entry.spans.push( { bornAt: time, diedAt: null } );
				entry.frames = 1;
				valuesOf( inside ).forEach( ( value, index ) => {
					if ( value === entry.latest[index] ) return;
					entry.samples[index]?.push( { time, value } );
					entry.latest[index] = value;
				} );
			}
		}
		ghosts.delete( added );
		hasDiverged = true;
	};

	const applyMutations = ( time: number ) => {
		const records = [ ...pendingRecords.splice( 0 ), ...observer.takeRecords() ];
		if ( records.length === 0 ) return false;
		const removals = removalsOf( records );
		for ( const added of additionsOf( records ) ) {
			const twin = entryOf.has( added )
				? undefined
				: removals.find( ( removal ) =>
					removal.parent === added.parentElement && isTwin( removal.element, added )
				);
			if ( twin ) {
				removals.splice( removals.indexOf( twin ), 1 );
				const next = elementsWithin( added );
				elementsWithin( twin.element ).forEach( ( old, index ) =>
					remap( old, next[index] )
				);
				continue;
			}
			const buriedTwin = entryOf.has( added )
				? undefined
				: [ ...ghosts.values() ].find( ( ghost ) =>
					ghost.parent === added.parentElement && isTwin( ghost.element, added )
				);
			if ( buriedTwin ) {
				const next = elementsWithin( added );
				elementsWithin( buriedTwin.element ).forEach( ( old, index ) =>
					remap( old, next[index] )
				);
			}
			revive( added, time );
		}
		removals.forEach( ( removal ) => bury( removal, time ) );
		return true;
	};

	const refreshSnapshots = () => {
		const alive = entries.filter( isAlive );
		if ( alive.length === 0 ) return;
		const perFrame = Math.ceil( ( alive.length * frameMs ) / snapshotRefreshMs );
		for ( let offset = 0; offset < Math.min( perFrame, alive.length ); offset++ ) {
			const entry = alive[( snapshotCursor + offset ) % alive.length];
			if ( entry ) snapshots.set( entry.element, snapshotOf( entry.element ) );
		}
		snapshotCursor = ( snapshotCursor + perFrame ) % alive.length;
	};

	const notePointer = ( entry: Entry, time: number, at: Point | null ) => {
		if ( !at || !entry.pointerFrames ) return;
		const own = centerOf( entry.element );
		const parentElement = entry.element === root ? null : flatParentOf( entry.element );
		const parent = parentElement ? centerOf( parentElement ) : own;
		entry.pointerFrames.push( {
			time,
			pointer: at,
			own,
			parent,
			inline: inlineValuesOf( entry.element )
		} );
	};

	const sample = ( entry: Entry, time: number, previousTime: number ) => {
		entry.frames++;
		let mismatches = 0;
		let changed = false;
		valuesOf( entry.element ).forEach( ( value, index ) => {
			const samples = entry.samples[index] ?? [];
			const before = entry.latest[index] ?? "";
			if ( value !== before ) {
				changed = true;
				if ( ( samples.at( -1 )?.time ?? 0 ) < previousTime ) {
					samples.push( { time: previousTime, value: before } );
				}
				samples.push( { time, value } );
				entry.latest[index] = value;
			}
			if ( entry.isOriginal && !isClose( value, entry.first[index] ?? "" ) ) mismatches++;
		} );
		return { mismatches, changed };
	};

	const isBackToStart = () => entries.every( ( entry ) => entry.isOriginal === isAlive( entry ) );

	try {
		const start = await nextFrame();
		elementsWithin( root ).forEach( ( original ) => track( original, 0, true ) );
		observer.observe( root, observed );
		const loop = createLoopWatch();
		let previousTime = 0;
		let reportedAt = 0;
		let lastChangeAt = 0;
		let loops = false;
		let duration = 0;
		while ( duration === 0 ) {
			const time = ( await nextFrame() ) - start;
			const previousRoot = root;
			if ( !follow() ) {
				if ( missingFrames > maxMissingFrames ) duration = previousTime;
				continue;
			}
			let changed = applyMutations( time ) || root !== previousRoot;
			const at = pointer.current();
			let mismatches = 0;
			for ( const entry of entries ) {
				if ( !isAlive( entry ) ) continue;
				if ( bornAtOf( entry ) !== time ) {
					const sampled = sample( entry, time, previousTime );
					mismatches += sampled.mismatches;
					changed ||= sampled.changed;
				}
				notePointer( entry, time, at );
			}
			refreshSnapshots();
			hasDiverged ||= mismatches > 0;
			if ( changed ) lastChangeAt = time;
			const loopDuration = loop.note(
				time,
				hasDiverged,
				mismatches === 0 && isBackToStart(),
				hasBirth
			);
			if ( loopDuration !== null ) {
				loops = true;
				duration = loopDuration;
			} else if ( time >= maxRecordingMs ) {
				const returnedAt = loop.pending();
				loops = returnedAt !== null;
				duration = returnedAt ?? time;
			} else if ( time - lastChangeAt >= quietMs ) {
				duration = lastChangeAt;
				break;
			}
			if ( time - reportedAt >= 1000 ) {
				reportedAt = time;
				onProgress?.( time );
			}
			previousTime = time;
		}
		if ( !hasDiverged || !root.isConnected ) return null;
		if ( duration < previousTime ) truncateAfter( entries, duration );
		return finishedRecording( {
			root,
			duration,
			loops,
			entries,
			ghosts: [ ...ghosts.values() ],
			snapshots
		} );
	} finally {
		observer.disconnect();
		pointer.stop();
		root.removeAttribute( motionTraceMarker );
		element.removeAttribute( motionTraceMarker );
	}
};

type Finished = {
	root: Element;
	duration: number;
	loops: boolean;
	entries: Entry[];
	ghosts: Ghost[];
	snapshots: Map<Element, StyleSnapshot>;
};

const closeTracks = ( entry: Entry, duration: number, loops: boolean ) => {
	const end = entry.spans.at( -1 )?.diedAt ?? duration;
	const endsAtStart = isAlive( entry ) && loops;
	entry.samples.forEach( ( samples, index ) => {
		if ( samples.length < 2 ) return;
		if ( ( samples.at( -1 )?.time ?? 0 ) >= end ) samples.pop();
		const value = endsAtStart ? entry.first[index] : entry.latest[index];
		samples.push( { time: end, value: value ?? "" } );
	} );
};

const finishedRecording = (
	{ root, duration, loops, entries, ghosts, snapshots }: Finished
): MotionRecording => {
	const tracks = new Map<Element, Map<string, MotionSample[]>>();
	const lifetimes = new Map<Element, Lifetime>();
	const pointerFrames = new Map<Element, PointerFrame[]>();
	for ( const entry of entries ) {
		closeTracks( entry, duration, loops );
		const byProperty = new Map<string, MotionSample[]>();
		entry.samples.forEach( ( samples, index ) => {
			const property = sampledProperties[index];
			if ( property && samples.length >= 2 ) byProperty.set( property, samples );
		} );
		if ( byProperty.size > 0 ) tracks.set( entry.element, byProperty );
		if ( !entry.isOriginal || entry.spans.length > 1 || !isAlive( entry ) ) {
			lifetimes.set( entry.element, {
				spans: entry.spans,
				display: entry.latest[displayIndex] ?? ""
			} );
		}
		if ( entry.pointerFrames && entry.pointerFrames.length > 0 ) {
			pointerFrames.set( entry.element, entry.pointerFrames );
		}
	}
	const buried = new Set(
		entries
			.filter( ( entry ) => entry.spans.length > 0 && !root.contains( entry.element ) )
			.map( ( entry ) => entry.element )
	);
	return {
		root,
		duration,
		loops,
		tracks,
		lifetimes,
		ghosts: ghosts.filter( ( ghost ) => buried.has( ghost.element ) ),
		snapshots: new Map( [ ...snapshots ].filter( ( [ element ] ) => buried.has( element ) ) ),
		pointerFrames
	};
};
