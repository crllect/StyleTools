import { childrenAcrossShadows, isOwnHost, parentAcrossShadows } from "../frames/shadowRoots";

export const directions = [ "parent", "child", "previous", "next" ] as const;

export type Direction = typeof directions[number];

export type KeyPress = { key: string; shiftKey: boolean };

const unrenderedTags = [ "style", "script", "template", "link", "meta", "slot" ];

const isRendered = ( element: Element ) =>
	!unrenderedTags.includes( element.localName ) && element.getClientRects().length > 0;

const renderedSiblings = ( element: Element ) => {
	const parent = element.parentElement ?? element.getRootNode();
	const siblings =
		parent instanceof Element || parent instanceof ShadowRoot || parent instanceof Document
			? [ ...parent.children ]
			: [ element ];
	return siblings.filter( ( sibling ) =>
		sibling === element || ( !isOwnHost( sibling ) && isRendered( sibling ) )
	);
};

const siblingOf = ( element: Element, step: 1 | -1 ) => {
	const siblings = renderedSiblings( element );
	if ( siblings.length < 2 ) return null;
	const index = siblings.indexOf( element );
	return siblings[( index + step + siblings.length ) % siblings.length] ?? null;
};

export const directionOf = ( { key, shiftKey }: KeyPress ): Direction | null => {
	if ( key === "ArrowUp" ) return "parent";
	if ( key === "ArrowDown" ) return "child";
	if ( key === "ArrowLeft" || ( key === "Tab" && shiftKey ) ) return "previous";
	if ( key === "ArrowRight" || key === "Tab" ) return "next";
	return null;
};

export const relativeOf = ( element: Element, direction: Direction ) => {
	if ( direction === "parent" ) return parentAcrossShadows( element );
	if ( direction === "child" ) return childrenAcrossShadows( element ).find( isRendered ) ?? null;
	return siblingOf( element, direction === "previous" ? -1 : 1 );
};
