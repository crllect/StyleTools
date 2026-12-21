import type { FrameBox, FrameBoxUpdate } from "../../shared/frames/frames";
import { maxWatchedBoxes } from "../../shared/frames/frames";
import { boxModelOf } from "../elements/boxModel";
import { boxQuadsOf, untransformedBoxOf } from "../elements/transforms";
import { contentMatrixOf } from "./frameGeometry";
import { isFrameElement } from "./frames";

type BoxWatchOptions = {
	elementOf: ( id: number ) => Element | null;
	report: ( update: FrameBoxUpdate ) => void;
};

const ownAttributePrefix = "data-st-";

const boxOfElement = ( id: number, element: Element ): FrameBox => {
	const quads = boxQuadsOf( element );
	return {
		id,
		box: quads ? untransformedBoxOf( element ) ?? boxModelOf( element ) : boxModelOf( element ),
		quads,
		content: isFrameElement( element ) ? contentMatrixOf( element ) : null
	};
};

const isOwnMutation = ( record: MutationRecord ) =>
	record.type === "attributes" && ( record.attributeName ?? "" ).startsWith( ownAttributePrefix );

const hasRunningAnimations = () =>
	document.getAnimations().some( ( animation ) => animation.playState === "running" );

export const createBoxWatch = ( { elementOf, report }: BoxWatchOptions ) => {
	let ids: number[] = [];
	let watchesScroll = false;
	let listeners: AbortController | null = null;
	let resizeObserver: ResizeObserver | null = null;
	let mutationObserver: MutationObserver | null = null;
	let queued: number | null = null;
	let lastSent = "";

	const measure = (): FrameBox[] =>
		ids.flatMap( ( id ) => {
			const element = elementOf( id );
			return element?.isConnected ? [ boxOfElement( id, element ) ] : [];
		} );

	const current = (): FrameBoxUpdate => ( {
		boxes: measure(),
		scroll: { x: window.scrollX, y: window.scrollY }
	} );

	const send = () => {
		const update = current();
		const text = JSON.stringify( update );
		if ( text === lastSent ) return;
		lastSent = text;
		report( update );
	};

	const queue = () => {
		if ( queued !== null ) return;
		queued = requestAnimationFrame( () => {
			queued = null;
			send();
			if ( ids.length > 0 && hasRunningAnimations() ) queue();
		} );
	};

	const observeElements = () => {
		resizeObserver?.disconnect();
		if ( !resizeObserver ) return;
		resizeObserver.observe( document.documentElement );
		ids.forEach( ( id ) => {
			const element = elementOf( id );
			if ( element ) resizeObserver?.observe( element );
		} );
	};

	const stop = () => {
		listeners?.abort();
		listeners = null;
		resizeObserver?.disconnect();
		resizeObserver = null;
		mutationObserver?.disconnect();
		mutationObserver = null;
		if ( queued !== null ) cancelAnimationFrame( queued );
		queued = null;
	};

	const start = () => {
		if ( listeners ) return;
		listeners = new AbortController();
		const options = { capture: true, passive: true, signal: listeners.signal };
		window.addEventListener( "scroll", queue, options );
		window.addEventListener( "resize", queue, options );
		resizeObserver = new ResizeObserver( queue );
		mutationObserver = new MutationObserver( ( records ) => {
			if ( !records.every( isOwnMutation ) ) queue();
		} );
		mutationObserver.observe( document, { attributes: true, childList: true, subtree: true } );
	};

	const refresh = () => {
		if ( ids.length === 0 && !watchesScroll ) {
			stop();
			return;
		}
		start();
		observeElements();
		queue();
	};

	return {
		watch: ( next: number[] ) => {
			ids = next.slice( 0, maxWatchedBoxes );
			refresh();
			const update = current();
			lastSent = JSON.stringify( update );
			return update.boxes;
		},
		watchScroll: () => {
			if ( watchesScroll ) return;
			watchesScroll = true;
			refresh();
		},
		clear: () => {
			ids = [];
			watchesScroll = false;
			lastSent = "";
			stop();
		}
	};
};
