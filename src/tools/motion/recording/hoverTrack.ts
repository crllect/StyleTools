import { deepElementFromPoint, shadowRootOf } from "../../../core/frames/shadowRoots";
import { sameElements } from "./recordingTracks";

export type HoverSample = { time: number; elements: Element[] };

export const hoveredBy = ( element: Element ): Element[] => {
	const control = element.closest( "label" )?.control ?? null;
	return control && control !== element ? [ element, control ] : [ element ];
};

const deepestHovered = () => {
	let hovered: Element | null = null;
	let scope: Document | ShadowRoot | null = document;
	while ( scope ) {
		const inner: Element | null = [ ...scope.querySelectorAll( ":hover" ) ].at( -1 ) ?? null;
		if ( !inner ) break;
		hovered = inner;
		scope = shadowRootOf( inner );
	}
	return hovered;
};

export const createHoverTrack = ( isOurs: ( node: Node ) => boolean ) => {
	let samples: HoverSample[] = [];
	let startedAt = 0;
	let pointer: { x: number; y: number } | null = null;

	const pageElementOf = ( target: EventTarget | null | undefined ) =>
		target instanceof Element && !isOurs( target ) ? target : null;

	const push = ( at: number, element: Element | null ) => {
		const elements = element ? hoveredBy( element ) : [];
		const last = samples.at( -1 );
		if ( sameElements( last?.elements ?? [], elements ) ) return;
		samples.push( { time: Math.max( at - startedAt, last?.time ?? 0, 0 ), elements } );
	};

	const onPointerMove = ( event: PointerEvent ) => {
		pointer = { x: event.clientX, y: event.clientY };
		for ( const point of event.getCoalescedEvents().slice( 0, -1 ) ) {
			const element = deepElementFromPoint( null, point.clientX, point.clientY );
			push( point.timeStamp, pageElementOf( element ) );
		}
		push( performance.now(), pageElementOf( event.composedPath()[0] ) );
	};

	const onPointerOver = ( event: PointerEvent ) => {
		pointer = { x: event.clientX, y: event.clientY };
		push( performance.now(), pageElementOf( event.composedPath()[0] ) );
	};

	const onPointerOut = ( event: PointerEvent ) => {
		if ( event.relatedTarget !== null ) return;
		pointer = null;
		push( performance.now(), null );
	};

	const onScroll = () => {
		if ( pointer === null ) return;
		const element = deepElementFromPoint( null, pointer.x, pointer.y );
		push( performance.now(), pageElementOf( element ) );
	};

	const start = ( at: number, signal: AbortSignal ) => {
		samples = [];
		startedAt = at;
		pointer = null;
		push( at, pageElementOf( deepestHovered() ) );
		const options = { capture: true, passive: true, signal };
		window.addEventListener( "pointermove", onPointerMove, options );
		window.addEventListener( "pointerover", onPointerOver, options );
		window.addEventListener( "pointerout", onPointerOut, options );
		document.addEventListener( "scroll", onScroll, options );
	};

	return {
		start,
		samples: () => samples
	};
};
