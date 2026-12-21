import type { FrameHit } from "../../shared/frames/frames";
import { allElements } from "./shadowRoots";

export type FrameElement = HTMLIFrameElement | HTMLFrameElement;

export type RemoteTarget = { frame: FrameElement; hit: FrameHit };

export const isFrameElement = ( element: Element | null ): element is FrameElement =>
	element instanceof HTMLIFrameElement || element instanceof HTMLFrameElement;

export const contentOffsetOf = ( frame: FrameElement ) => {
	const rect = frame.getBoundingClientRect();
	const style = getComputedStyle( frame );
	return {
		x: rect.left + parseFloat( style.borderLeftWidth ) + parseFloat( style.paddingLeft ),
		y: rect.top + parseFloat( style.borderTopWidth ) + parseFloat( style.paddingTop )
	};
};

export const frameTokenOf = ( frame: FrameElement ) =>
	window.styleToolsBootstrap?.tokenOfFrame( frame ) ?? null;

export const frameOfToken = ( token: string ) =>
	allElements().filter( isFrameElement ).find( ( frame ) => frameTokenOf( frame ) === token )
		?? null;
