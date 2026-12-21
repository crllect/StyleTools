import { isOwnHost, shadowRootOf } from "../../frames/shadowRoots";

type RecordedParent = { parent: Element; parentNode: ParentNode | null };

const recordedParents = new WeakMap<Node, RecordedParent>();

const isShadowSlot = ( node: Node ): node is HTMLSlotElement =>
	node instanceof HTMLSlotElement && node.getRootNode() instanceof ShadowRoot;

const withSlotsExpanded = ( nodes: Iterable<Node> ): Node[] =>
	[ ...nodes ].flatMap( ( node ) =>
		isShadowSlot( node )
			? withSlotsExpanded( node.assignedNodes( { flatten: true } ) )
			: [ node ]
	);

const isOwnUi = ( node: Node ) => node instanceof Element && isOwnHost( node );

export const flatChildNodesOf = ( parent: Element ): Node[] => {
	const children = withSlotsExpanded( ( shadowRootOf( parent ) ?? parent ).childNodes )
		.filter( ( child ) => !isOwnUi( child ) );
	children.forEach( ( child ) =>
		recordedParents.set( child, { parent, parentNode: child.parentNode } )
	);
	return children;
};

export const flatChildrenOf = ( parent: Element ) =>
	flatChildNodesOf( parent ).filter( ( child ): child is Element => child instanceof Element );

export const flatElementsOf = ( root: Element ) => {
	const elements: Element[] = [];
	const visit = ( element: Element ) => {
		elements.push( element );
		flatChildrenOf( element ).forEach( visit );
	};
	visit( root );
	return elements;
};

export const flatDescendantsOf = ( root: Element ) => flatElementsOf( root ).slice( 1 );

export const flatParentOf = ( element: Element ): Element | null => {
	const recorded = recordedParents.get( element );
	if ( recorded && recorded.parentNode === element.parentNode ) return recorded.parent;
	const slot = element.assignedSlot;
	if ( slot ) return flatParentOf( slot );
	const parent = element.parentNode;
	if ( parent instanceof ShadowRoot ) return parent.host;
	return parent instanceof Element ? parent : null;
};

export const isFlatWithin = ( root: Element, element: Element ) => {
	for ( let current: Element | null = element; current; current = flatParentOf( current ) ) {
		if ( current === root ) return true;
	}
	return false;
};

export const flatTextOf = ( element: Element ): string =>
	flatChildNodesOf( element )
		.map( ( child ) =>
			child instanceof Element
				? flatTextOf( child )
				: child.nodeType === Node.TEXT_NODE
				? child.textContent ?? ""
				: ""
		)
		.join( "" );

const htmlNamespace = "http://www.w3.org/1999/xhtml";

export const isCustomElement = ( element: Element ) =>
	element.namespaceURI === htmlNamespace && element.localName.includes( "-" );

export const plainTagOf = ( element: Element ) =>
	getComputedStyle( element ).display.startsWith( "inline" ) ? "span" : "div";

const copyAttributes = ( from: Element, to: Element ) => {
	for ( const { name, value } of from.attributes ) {
		try {
			to.setAttribute( name, value ?? "" );
		} catch {
			continue;
		}
	}
};

const shallowCopyOf = ( node: Node ) => {
	if ( !( node instanceof Element ) || !isCustomElement( node ) ) return node.cloneNode( false );
	const copy = document.createElementNS( htmlNamespace, plainTagOf( node ) );
	copyAttributes( node, copy );
	return copy;
};

export type FlatCopy = { copy: Element; copyOf: Map<Node, Node> };

export const cloneFlat = ( root: Element ): FlatCopy => {
	const copyOf = new Map<Node, Node>();
	const copyNode = ( node: Node ): Node => {
		const copy = shallowCopyOf( node );
		copyOf.set( node, copy );
		if ( node instanceof Element ) {
			flatChildNodesOf( node ).forEach( ( child ) => copy.appendChild( copyNode( child ) ) );
		}
		return copy;
	};
	const copy = copyNode( root );
	return { copy: copy instanceof Element ? copy : root, copyOf };
};

export const elementPairsOf = ( copyOf: ReadonlyMap<Node, Node> ) =>
	[ ...copyOf ].flatMap( ( [ original, copy ] ) =>
		original instanceof Element && copy instanceof Element ? [ { original, copy } ] : []
	);
