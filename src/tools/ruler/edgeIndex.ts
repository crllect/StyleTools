import { allElements, parentAcrossShadows } from "../../core/frames/shadowRoots";
import { pageElementAt } from "../../core/input/pageInput";
import type { Rect } from "../../core/overlay/geometry";
import type { SnapTarget } from "./boxTargets";
import { targetsOf } from "./boxTargets";

type Axis = "vertical" | "horizontal";

type Side = "start" | "end";

type IndexedEdge = { position: number; side: Side; target: SnapTarget; element: Element };

type Edges = Record<Axis, IndexedEdge[]>;

export type EdgeIndex = ReturnType<typeof createEdgeIndex>;

const sliceMs = 4;
const maxElements = 20_000;
const rebuildGapMs = 500;
const checkedMatches = 24;
const hitInset = 1;

const emptyEdges = (): Edges => ( { vertical: [], horizontal: [] } );

const isInView = ( rect: DOMRect ) =>
	rect.right >= 0
	&& rect.bottom >= 0
	&& rect.left <= window.innerWidth
	&& rect.top <= window.innerHeight;

const toDocument = ( rect: Rect ): Rect => ( {
	...rect,
	left: rect.left + window.scrollX,
	top: rect.top + window.scrollY
} );

const toViewport = ( rect: Rect ): Rect => ( {
	...rect,
	left: rect.left - window.scrollX,
	top: rect.top - window.scrollY
} );

const firstAtOrAbove = ( edges: IndexedEdge[], position: number ) => {
	let low = 0;
	let high = edges.length;
	while ( low < high ) {
		const middle = ( low + high ) >> 1;
		if ( ( edges[middle]?.position ?? 0 ) < position ) low = middle + 1;
		else high = middle;
	}
	return low;
};

const edgesWithin = ( edges: IndexedEdge[], position: number, distance: number ) => {
	const found: IndexedEdge[] = [];
	for (
		let index = firstAtOrAbove( edges, position - distance );
		index < edges.length && ( edges[index]?.position ?? Infinity ) <= position + distance;
		index++
	) {
		const edge = edges[index];
		if ( edge ) found.push( edge );
	}
	return found;
};

const isInside = ( hit: Element | null, element: Element ) => {
	for ( let current = hit; current; current = parentAcrossShadows( current ) ) {
		if ( current === element ) return true;
	}
	return false;
};

const sidePoints = ( rect: DOMRect, axis: Axis, side: Side ) => {
	const across = axis === "vertical"
		? side === "start" ? rect.left + hitInset : rect.right - hitInset
		: side === "start"
		? rect.top + hitInset
		: rect.bottom - hitInset;
	const [ from, to ] = axis === "vertical"
		? [ rect.top + hitInset, rect.bottom - hitInset ]
		: [ rect.left + hitInset, rect.right - hitInset ];
	return [ from, ( from + to ) / 2, to ].map( ( along ) =>
		axis === "vertical" ? { x: across, y: along } : { x: along, y: across }
	);
};

const isOnScreen = ( { x, y }: { x: number; y: number } ) =>
	x >= 0 && y >= 0 && x < window.innerWidth && y < window.innerHeight;

export const createEdgeIndex = ( host: HTMLElement | null ) => {
	let edges = emptyEdges();
	let buildFrame: number | null = null;
	let rebuildTimer: ReturnType<typeof setTimeout> | undefined;
	let lastBuildAt = 0;
	let isDisposed = false;
	let isStale = false;

	const isOwnNode = ( node: Node ) => host !== null && ( node === host || host.contains( node ) );

	const isIndexed = ( element: Element ) =>
		element !== document.documentElement && element !== document.body && !isOwnNode( element );

	const edgesOf = ( element: Element, into: Edges ) => {
		for ( const target of targetsOf( element ) ) {
			const rect = toDocument( target.rect );
			const stored = { ...target, rect };
			into.vertical.push(
				{ position: rect.left, side: "start", target: stored, element },
				{ position: rect.left + rect.width, side: "end", target: stored, element }
			);
			into.horizontal.push(
				{ position: rect.top, side: "start", target: stored, element },
				{ position: rect.top + rect.height, side: "end", target: stored, element }
			);
		}
	};

	const build = () => {
		lastBuildAt = performance.now();
		isStale = false;
		const elements = allElements().filter( isIndexed ).slice( 0, maxElements );
		const next = emptyEdges();
		let index = 0;
		const step = () => {
			buildFrame = null;
			if ( isDisposed ) return;
			const deadline = performance.now() + sliceMs;
			while ( index < elements.length && performance.now() < deadline ) {
				const element = elements[index++];
				if ( !element?.isConnected ) continue;
				const rect = element.getBoundingClientRect();
				if ( ( rect.width === 0 && rect.height === 0 ) || !isInView( rect ) ) continue;
				edgesOf( element, next );
			}
			if ( index < elements.length ) {
				buildFrame = requestAnimationFrame( step );
				return;
			}
			const byPosition = ( first: IndexedEdge, second: IndexedEdge ) =>
				first.position - second.position;
			edges = {
				vertical: next.vertical.sort( byPosition ),
				horizontal: next.horizontal.sort( byPosition )
			};
		};
		step();
	};

	const invalidate = () => {
		isStale = true;
	};

	const rebuildIfStale = () => {
		if ( isDisposed || !isStale || rebuildTimer !== undefined ) return;
		const waitMs = Math.max( 0, lastBuildAt + rebuildGapMs - performance.now() );
		rebuildTimer = setTimeout( () => {
			rebuildTimer = undefined;
			if ( buildFrame !== null ) cancelAnimationFrame( buildFrame );
			build();
		}, waitMs );
	};

	const onMutations = ( records: MutationRecord[] ) => {
		if ( records.some( ( record ) => !isOwnNode( record.target ) ) ) invalidate();
	};

	const observer = new MutationObserver( onMutations );
	const listening = new AbortController();
	observer.observe( document.documentElement, {
		childList: true,
		subtree: true,
		attributes: true,
		attributeFilter: [ "class", "style" ]
	} );
	window.addEventListener( "scroll", invalidate, {
		capture: true,
		passive: true,
		signal: listening.signal
	} );
	window.addEventListener( "resize", invalidate, { signal: listening.signal } );
	build();

	const isVisibleSide = (
		element: Element,
		axis: Axis,
		side: Side,
		checked: Map<string, boolean>
	) => {
		const key = `${axis} ${side}`;
		const known = checked.get( key );
		if ( known !== undefined ) return known;
		const isShown = element.checkVisibility( {
			opacityProperty: true,
			visibilityProperty: true
		} );
		const visible = isShown
			&& sidePoints( element.getBoundingClientRect(), axis, side )
				.filter( isOnScreen )
				.some( ( { x, y } ) => isInside( pageElementAt( host, x, y ), element ) );
		checked.set( key, visible );
		return visible;
	};

	const near = ( xs: number[], ys: number[], distance: number ): SnapTarget[] => {
		rebuildIfStale();
		const matches = [
			...xs.flatMap( ( x ) =>
				edgesWithin( edges.vertical, x + window.scrollX, distance ).map( ( edge ) => ( {
					edge,
					axis: "vertical" as const,
					away: Math.abs( edge.position - x - window.scrollX )
				} ) )
			),
			...ys.flatMap( ( y ) =>
				edgesWithin( edges.horizontal, y + window.scrollY, distance ).map( ( edge ) => ( {
					edge,
					axis: "horizontal" as const,
					away: Math.abs( edge.position - y - window.scrollY )
				} ) )
			)
		]
			.sort( ( first, second ) => first.away - second.away )
			.slice( 0, checkedMatches );
		const checked = new Map<Element, Map<string, boolean>>();
		const targets = new Set<SnapTarget>();
		for ( const { edge, axis } of matches ) {
			const sides = checked.get( edge.element ) ?? new Map<string, boolean>();
			checked.set( edge.element, sides );
			if ( isVisibleSide( edge.element, axis, edge.side, sides ) ) targets.add( edge.target );
		}
		return [ ...targets ].map( ( target ) => ( {
			...target,
			rect: toViewport( target.rect )
		} ) );
	};

	const dispose = () => {
		isDisposed = true;
		observer.disconnect();
		listening.abort();
		clearTimeout( rebuildTimer );
		if ( buildFrame !== null ) cancelAnimationFrame( buildFrame );
		edges = emptyEdges();
	};

	return { near, invalidate, dispose };
};
