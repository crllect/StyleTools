import { allShadowRoots } from "../frames/shadowRoots";

export type MotionScope = Document | ShadowRoot;

const scopesRefreshMs = 1000;
const walkTimeShare = 50;
const ownHostTagName = "style-tools";

let shadowRoots: ShadowRoot[] = [];
let shadowRootsReadAt = -Infinity;
let refreshAfterMs = scopesRefreshMs;

export const forgetScopes = () => {
	shadowRootsReadAt = -Infinity;
};

export const addScopes = ( roots: ShadowRoot[] ) => {
	const known = new Set( shadowRoots );
	shadowRoots = [ ...shadowRoots, ...roots.filter( ( root ) => !known.has( root ) ) ];
};

const walkShadowRoots = () => {
	const startedAt = performance.now();
	shadowRoots = allShadowRoots();
	shadowRootsReadAt = performance.now();
	refreshAfterMs = Math.max( scopesRefreshMs, ( shadowRootsReadAt - startedAt ) * walkTimeShare );
};

export const knownScopes = (): MotionScope[] => {
	if ( performance.now() - shadowRootsReadAt >= refreshAfterMs ) walkShadowRoots();
	else shadowRoots = shadowRoots.filter( ( root ) => root.host.isConnected );
	return [ document, ...shadowRoots ];
};

const isOwnAnimation = ( animation: Animation ) => {
	const effect = animation.effect;
	return effect instanceof KeyframeEffect && effect.target?.localName === ownHostTagName;
};

export const pageAnimations = () => {
	const found = new Set<Animation>();
	for ( const scope of knownScopes() ) {
		for ( const animation of scope.getAnimations() ) {
			if ( !isOwnAnimation( animation ) ) found.add( animation );
		}
	}
	return [ ...found ];
};

export const findAcross = <Found extends Element = Element>( selector: string ) =>
	knownScopes().flatMap( ( scope ) => [ ...scope.querySelectorAll<Found>( selector ) ] );
