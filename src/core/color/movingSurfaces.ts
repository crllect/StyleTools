import { isFrameElement } from "../frames/frames";
import { isLiveSource } from "./liveSample";

const smilSelector = "animate, animateTransform, animateMotion, set";
const animatedAncestorDepth = 4;

const isAnimating = ( element: Element | null ) => {
	let current = element;
	for ( let depth = 0; current && depth < animatedAncestorDepth; depth++ ) {
		if ( current.getAnimations().some( ( animation ) => animation.playState === "running" ) ) {
			return true;
		}
		current = current.parentElement;
	}
	return false;
};

export const isMovingSurface = ( element: Element | null ) =>
	isLiveSource( element )
	|| isFrameElement( element )
	|| element instanceof HTMLEmbedElement
	|| element instanceof HTMLObjectElement
	|| element?.closest( "svg" )?.querySelector( smilSelector ) != null
	|| isAnimating( element );
