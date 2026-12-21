import { treeWindowSize, windowStartAround } from "../../shared/frames/treeLists";
import type { Distances, ElementTree, NodeRef, Sides, TreeEntry, TreeLevel, TreeList } from "../../shared/properties";
import { parseCssColor, toHex } from "../color/cssColor";
import { isFrameElement } from "../frames/frames";
import { childrenAcrossShadows, containingShadowRoot, declaredModeOf, parentAcrossShadows } from "../frames/shadowRoots";
import { shortNameOf } from "../selectors/selector";
import type { NodeIds } from "./nodeIds";
import { roundTo } from "./units";

const unlistedTags = [ "script", "style", "template", "link", "meta", "noscript", "style-tools" ];

const isListed = ( element: Element ) => !unlistedTags.includes( element.localName );

export const shadowNoteOf = ( element: Element ) => {
	const root = containingShadowRoot( element );
	if ( !root ) return "";
	return `In the ${declaredModeOf( root )} shadow root of <${root.host.localName}>`;
};

const siblingsOf = ( element: Element ) => {
	const parent = element.parentElement ?? element.getRootNode();
	return parent instanceof Element || parent instanceof ShadowRoot || parent instanceof Document
		? [ ...parent.children ].filter( isListed )
		: [ element ];
};

const childrenOf = ( element: Element, kept: Element | null = null ) =>
	childrenAcrossShadows( element ).filter( ( child ) => child === kept || isListed( child ) );

export const layoutHintOf = ( element: Element ) => {
	const style = getComputedStyle( element );
	const display = style.display.includes( "flex" )
		? `flex ${style.flexDirection.startsWith( "column" ) ? "column" : "row"}`
		: style.display.includes( "grid" )
		? "grid"
		: style.display;
	const position = [ "absolute", "fixed", "sticky" ].includes( style.position )
		? ` - ${style.position}`
		: "";
	return `${display}${position}`;
};

const ancestryOf = ( element: Element ) => {
	const path = [ element ];
	for ( let current = element; current !== document.body; ) {
		const parent = parentAcrossShadows( current );
		if ( !parent ) break;
		path.unshift( parent );
		current = parent;
	}
	return path;
};

export type TreeReader = ReturnType<typeof createTreeReader>;

const childFrameTokenOf = ( element: Element ) =>
	isFrameElement( element ) ? window.styleToolsBootstrap?.tokenOfFrame( element ) ?? null : null;

export const createTreeReader = ( ids: NodeIds, frame: string | null ) => {
	const refOf = ( element: Element ): NodeRef => ( { frame, id: ids.idOf( element ) } );

	const entryOf = ( element: Element ): TreeEntry => ( {
		node: refOf( element ),
		name: shortNameOf( element ),
		hint: layoutHintOf( element ),
		childCount: childFrameTokenOf( element ) ? 1 : childrenOf( element ).length
	} );

	const listOf = ( children: Element[], start: number, count: number ): TreeList => {
		const from = Math.max( 0, Math.min( start, children.length ) );
		return {
			entries: children.slice( from, from + count ).map( entryOf ),
			start: from,
			childCount: children.length
		};
	};

	const levelOf = ( parent: Element, pathChild: Element | null ): TreeLevel => {
		const children = childrenOf( parent, pathChild );
		const index = pathChild ? Math.max( children.indexOf( pathChild ), 0 ) : 0;
		return {
			parent: entryOf( parent ),
			children: listOf(
				children,
				windowStartAround( index, children.length ),
				treeWindowSize
			)
		};
	};

	const treeOf = ( element: Element ): ElementTree => {
		const path = ancestryOf( element );
		return {
			selected: refOf( element ),
			levels: path.map( ( node, index ) => levelOf( node, path[index + 1] ?? null ) )
		};
	};

	const childListOf = ( id: number, start: number, count: number ) => {
		const element = ids.elementOf( id );
		return element
			? listOf(
				childrenOf( element ),
				start,
				Math.min( Math.max( count, 0 ), treeWindowSize )
			)
			: null;
	};

	const childFrameOf = ( id: number ) => {
		const element = ids.elementOf( id );
		return element ? childFrameTokenOf( element ) : null;
	};

	const rootEntry = () => {
		const root = document.body ?? document.documentElement;
		return root ? entryOf( root ) : null;
	};

	const levelsTo = ( id: number ) => {
		const element = ids.elementOf( id );
		return element ? treeOf( element ).levels : null;
	};

	return {
		treeOf,
		childListOf,
		childFrameOf,
		rootEntry,
		levelsTo,
		refOf,
		elementOf: ids.elementOf
	};
};

const insideEdgesOf = ( element: Element ) => {
	const rect = element.getBoundingClientRect();
	const style = getComputedStyle( element );
	const edge = ( name: string ) => parseFloat( style.getPropertyValue( name ) ) || 0;
	return {
		top: rect.top + edge( "border-top-width" ),
		left: rect.left + edge( "border-left-width" ),
		right: rect.right - edge( "border-right-width" ),
		bottom: rect.bottom - edge( "border-bottom-width" )
	};
};

const gapBetween = ( first: DOMRect, second: DOMRect ) => {
	const horizontal = second.left >= first.right
		? second.left - first.right
		: first.left >= second.right
		? first.left - second.right
		: null;
	const vertical = second.top >= first.bottom
		? second.top - first.bottom
		: first.top >= second.bottom
		? first.top - second.bottom
		: null;
	if ( vertical !== null && ( horizontal === null || vertical >= horizontal ) ) {
		return { axis: "vertical" as const, gap: roundTo( vertical, 2 ) };
	}
	return horizontal === null
		? null
		: { axis: "horizontal" as const, gap: roundTo( horizontal, 2 ) };
};

const neighbour = ( element: Element, step: 1 | -1 ) => {
	const siblings = siblingsOf( element ).filter( ( sibling ) =>
		sibling === element || sibling.getClientRects().length > 0
	);
	return siblings[siblings.indexOf( element ) + step] ?? null;
};

export const distancesOf = ( element: Element ): Distances => {
	const rect = element.getBoundingClientRect();
	const parent = parentAcrossShadows( element );
	const parentBox = parent && parent !== document.documentElement
		? insideEdgesOf( parent )
		: null;
	const toParent: Sides | null = parentBox
		? {
			top: roundTo( rect.top - parentBox.top, 2 ),
			right: roundTo( parentBox.right - rect.right, 2 ),
			bottom: roundTo( parentBox.bottom - rect.bottom, 2 ),
			left: roundTo( rect.left - parentBox.left, 2 )
		}
		: null;
	const siblingOf = ( step: 1 | -1 ) => {
		const found = neighbour( element, step );
		const gap = found ? gapBetween( rect, found.getBoundingClientRect() ) : null;
		return { found, gap };
	};
	const before = siblingOf( -1 );
	const after = siblingOf( 1 );
	const gapOf = ( { found, gap }: ReturnType<typeof siblingOf> ) =>
		found && gap ? { name: shortNameOf( found ), ...gap } : null;
	const style = getComputedStyle( element );
	const marginOf = ( side: "top" | "bottom" ) =>
		parseFloat( style[`margin${side === "top" ? "Top" : "Bottom"}`] ) || 0;
	const siblingMarginOf = ( target: Element | null, property: string ) =>
		target ? parseFloat( getComputedStyle( target ).getPropertyValue( property ) ) || 0 : 0;
	const collapses = /^(block|list-item)/.test( style.display )
		&& style.float === "none"
		&& style.position !== "absolute"
		&& style.position !== "fixed"
		&& style.overflowX === "visible"
		&& style.overflowY === "visible";
	const collapsedAt = (
		gap: number | null | undefined,
		margin: number,
		neighbourMargin: number
	) => collapses
		&& margin > 0
		&& gap !== null
		&& gap !== undefined
		&& gap + 0.5 < margin + neighbourMargin;
	const topGap = before.gap?.axis === "vertical" ? before.gap.gap : toParent?.top;
	const bottomGap = after.gap?.axis === "vertical" ? after.gap.gap : toParent?.bottom;
	return {
		parent: toParent,
		previous: gapOf( before ),
		next: gapOf( after ),
		collapsed: {
			top: collapsedAt(
				topGap,
				marginOf( "top" ),
				before.gap?.axis === "vertical"
					? siblingMarginOf( before.found, "margin-bottom" )
					: 0
			),
			bottom: collapsedAt(
				bottomGap,
				marginOf( "bottom" ),
				after.gap?.axis === "vertical" ? siblingMarginOf( after.found, "margin-top" ) : 0
			)
		}
	};
};

const opacityOf = ( style: CSSStyleDeclaration ) => {
	const opacity = Number.parseFloat( style.opacity );
	return Number.isNaN( opacity ) ? 1 : opacity;
};

const textBackdropOf = ( element: Element ) => {
	let fade = 1;
	for (
		let current: Element | null = element;
		current;
		current = parentAcrossShadows( current )
	) {
		const style = getComputedStyle( current );
		if ( style.backgroundImage !== "none" ) return null;
		const parsed = parseCssColor( style.backgroundColor );
		if ( parsed && parsed.alpha > 0 ) return { hex: toHex( parsed.rgb ), fade };
		fade *= opacityOf( style );
	}
	return { hex: "#FFFFFF", fade };
};

export const textBackgroundOf = ( element: Element ) => textBackdropOf( element )?.hex ?? null;

export const blendOver = ( css: string, backgroundHex: string | null, opacity: number ) => {
	const color = parseCssColor( css );
	const backdrop = backgroundHex ? parseCssColor( backgroundHex ) : null;
	const alpha = ( color?.alpha ?? 1 ) * opacity;
	if ( !color || !backdrop || alpha >= 1 ) return css;
	const [ red, green, blue ] = color.rgb.map( ( channel, index ) =>
		Math.round( channel * alpha + ( backdrop.rgb[index] ?? 0 ) * ( 1 - alpha ) )
	);
	return `rgb(${red} ${green} ${blue})`;
};

export const seenTextColorOf = ( element: Element ) => {
	const backdrop = textBackdropOf( element );
	if ( !backdrop ) return null;
	const parsed = parseCssColor(
		blendOver( getComputedStyle( element ).color, backdrop.hex, backdrop.fade )
	);
	return parsed ? { hex: toHex( parsed.rgb ), backgroundHex: backdrop.hex } : null;
};

export const animationCountOf = ( element: Element ) =>
	element.getAnimations( { subtree: true } ).length;
