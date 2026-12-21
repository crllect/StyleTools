import type { AnchorFeatures, ElementAnchor } from "../../shared/elementAnchor";
import { anchorPathLength, anchorScore, anchorTextLength, bestAnchorMatch, normalizedText, perfectAnchorScore } from "../../shared/elementAnchor";
import { allShadowRoots, containingShadowRoot, shadowRootOf } from "../frames/shadowRoots";
import { deepSelectorFor, selectorFor, shortNameOf } from "../selectors/selector";
import { resolveDeepSelector } from "../selectors/selectorCore";

const maxCandidates = 5000;

const leadingTextOf = ( element: Element ) => {
	const walker = document.createTreeWalker( element, NodeFilter.SHOW_TEXT );
	let text = "";
	for (
		let node = walker.nextNode();
		node && text.trim().length <= anchorTextLength;
		node = walker.nextNode()
	) {
		text = `${text} ${node.nodeValue ?? ""}`.replace( /\s+/g, " " );
	}
	return normalizedText( text );
};

const siblingsOf = ( element: Element ) =>
	element.parentElement?.children
		?? containingShadowRoot( element )?.children
		?? document.children;

const ancestorNamesOf = ( element: Element ) => {
	const names: string[] = [];
	for (
		let current = element.parentElement;
		current && names.length < anchorPathLength;
		current = current.parentElement
	) {
		names.push( shortNameOf( current ) );
	}
	return names;
};

const featuresOf = ( element: Element ): AnchorFeatures => ( {
	tag: element.localName,
	id: element.id,
	classes: [ ...element.classList ],
	text: leadingTextOf( element ),
	index: Array.prototype.indexOf.call( siblingsOf( element ), element ),
	path: ancestorNamesOf( element )
} );

export const anchorOf = ( element: Element ): ElementAnchor => {
	const root = containingShadowRoot( element );
	return {
		hosts: root ? deepSelectorFor( root.host ) : "",
		selector: selectorFor( element ),
		...featuresOf( element )
	};
};

export const rootOfAnchor = ( anchor: ElementAnchor ): Document | ShadowRoot | null => {
	if ( !anchor.hosts ) return document;
	const host = resolveDeepSelector( anchor.hosts );
	return host ? shadowRootOf( host ) : null;
};

const rootsFor = ( anchor: ElementAnchor ): (Document | ShadowRoot)[] => {
	const root = rootOfAnchor( anchor );
	return root ? [ root ] : allShadowRoots();
};

const queryAll = ( root: Document | ShadowRoot, selector: string ) => {
	try {
		return [ ...root.querySelectorAll( selector ) ];
	} catch {
		return [];
	}
};

const queryOne = ( root: Document | ShadowRoot, selector: string ) => {
	try {
		return root.querySelector( selector );
	} catch {
		return null;
	}
};

export const findByAnchor = ( anchor: ElementAnchor ): Element | null => {
	const roots = rootsFor( anchor );
	const selected = roots.flatMap( ( root ) => {
		const found = queryOne( root, anchor.selector );
		return found ? [ found ] : [];
	} );
	const [ onlySelected ] = selected;
	if (
		onlySelected
		&& selected.length === 1
		&& anchorScore( anchor, featuresOf( onlySelected ), true ) === perfectAnchorScore( anchor )
	) {
		return onlySelected;
	}
	const candidates = roots
		.flatMap( ( root ) => queryAll( root, CSS.escape( anchor.tag ) ) )
		.slice( 0, maxCandidates )
		.map( ( element ) => ( {
			item: element,
			features: featuresOf( element ),
			matchesSelector: selected.includes( element )
		} ) );
	return bestAnchorMatch( anchor, candidates );
};
