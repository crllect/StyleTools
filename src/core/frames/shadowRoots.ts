import { rootModeQueryEventName } from "../../shared/frames/shadowProtocol";

const maxShadowRoots = 2000;
const hostTagName = "style-tools";

export const isOwnHost = ( element: Element ) => element.localName === hostTagName;

export const shadowRootOf = ( element: Element ): ShadowRoot | null => {
	if ( isOwnHost( element ) ) return null;
	if ( element.shadowRoot ) return element.shadowRoot;
	try {
		return chrome.dom.openOrClosedShadowRoot( element as HTMLElement ) ?? null;
	} catch {
		return null;
	}
};

export const declaredModeOf = ( root: ShadowRoot ): ShadowRootMode => {
	if ( root.mode === "closed" ) return "closed";
	const query = new CustomEvent( rootModeQueryEventName, { cancelable: true, composed: true } );
	return root.host.dispatchEvent( query ) ? "open" : "closed";
};

export const containingShadowRoot = ( element: Element ) => {
	const root = element.getRootNode();
	return root instanceof ShadowRoot ? root : null;
};

export const parentAcrossShadows = ( element: Element ) =>
	element.parentElement ?? containingShadowRoot( element )?.host ?? null;

export const childrenAcrossShadows = ( element: Element ) =>
	[ ...( shadowRootOf( element )?.children ?? [] ), ...element.children ].filter( ( child ) =>
		!isOwnHost( child )
	);

export const hostChainOf = ( element: Element ) => {
	const hosts: Element[] = [];
	for (
		let root = containingShadowRoot( element );
		root;
		root = containingShadowRoot( root.host )
	) {
		hosts.unshift( root.host );
	}
	return hosts;
};

export const allShadowRoots = ( start: Document | ShadowRoot = document ) => {
	const roots: ShadowRoot[] = [];
	const visit = ( root: Document | ShadowRoot ) => {
		const walker = document.createTreeWalker( root, NodeFilter.SHOW_ELEMENT );
		for (
			let node = walker.nextNode();
			node && roots.length < maxShadowRoots;
			node = walker.nextNode()
		) {
			const shadowRoot = node instanceof Element ? shadowRootOf( node ) : null;
			if ( !shadowRoot ) continue;
			roots.push( shadowRoot );
			visit( shadowRoot );
		}
	};
	visit( start );
	return roots;
};

export const shadowRootsWithin = ( root: Element ) =>
	[ root, ...root.querySelectorAll( "*" ) ].flatMap( ( element ) => {
		const shadowRoot = shadowRootOf( element );
		return shadowRoot ? [ shadowRoot, ...allShadowRoots( shadowRoot ) ] : [];
	} );

export const animationsWithin = ( root: Element ) => [
	...root.getAnimations( { subtree: true } ),
	...shadowRootsWithin( root ).flatMap( ( shadowRoot ) => shadowRoot.getAnimations() )
];

export const allElements = ( start: Document | ShadowRoot = document ) =>
	[
		...start.querySelectorAll( "*" ),
		...allShadowRoots( start ).flatMap( ( root ) => [ ...root.querySelectorAll( "*" ) ] )
	]
		.filter( ( element ) => !isOwnHost( element ) );

export const deepElementFromPoint = ( host: HTMLElement | null, x: number, y: number ) => {
	const isPageCandidate = ( candidate: Element ) => candidate !== host && !isOwnHost( candidate );
	let element = document.elementsFromPoint( x, y ).find( isPageCandidate ) ?? null;
	for (
		let root = element ? shadowRootOf( element ) : null;
		root && element;
		root = shadowRootOf( element )
	) {
		const shadowRoot: ShadowRoot = root;
		const inner = shadowRoot.elementsFromPoint( x, y ).find( ( candidate ) =>
			isPageCandidate( candidate ) && shadowRoot.contains( candidate )
		);
		if ( !inner ) break;
		element = inner;
	}
	return element;
};
