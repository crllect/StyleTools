import { parentAcrossShadows } from "../../core/frames/shadowRoots";
import { shortNameOf } from "../../core/selectors/selector";
import type { StackingLayer, StackingReport } from "../../shared/toolViews";

const flexOrGrid = /flex|grid/;
const paintContainment = /layout|paint|strict|content/;
const compositedHint = /transform|opacity|filter|perspective/;

const parentDisplayOf = ( element: Element ) =>
	element.parentElement ? getComputedStyle( element.parentElement ).display : "";

const stackingReasonOf = ( element: Element ) => {
	const style = getComputedStyle( element );
	const hasZIndex = style.zIndex !== "auto";
	if ( element === document.documentElement ) return "the page root";
	if ( [ "fixed", "sticky" ].includes( style.position ) ) return `position: ${style.position}`;
	if ( hasZIndex && style.position !== "static" ) return `position: ${style.position} + z-index`;
	if ( hasZIndex && flexOrGrid.test( parentDisplayOf( element ) ) ) {
		return "flex or grid item + z-index";
	}
	if ( Number( style.opacity ) < 1 ) return `opacity: ${style.opacity}`;
	if ( style.transform !== "none" ) return "transform";
	if ( style.filter !== "none" ) return "filter";
	if ( style.backdropFilter !== "none" ) return "backdrop-filter";
	if ( style.perspective !== "none" ) return "perspective";
	if ( style.clipPath !== "none" ) return "clip-path";
	if ( style.maskImage !== "none" ) return "mask";
	if ( style.mixBlendMode !== "normal" ) return `mix-blend-mode: ${style.mixBlendMode}`;
	if ( style.isolation === "isolate" ) return "isolation: isolate";
	if ( compositedHint.test( style.willChange ) ) return `will-change: ${style.willChange}`;
	if ( paintContainment.test( style.contain ) ) return `contain: ${style.contain}`;
	if ( style.containerType !== "normal" ) return `container-type: ${style.containerType}`;
	return null;
};

const zIndexOf = ( element: Element ) => getComputedStyle( element ).zIndex;

const layerOf = ( element: Element, reason: string ): StackingLayer => ( {
	name: shortNameOf( element ),
	zIndex: zIndexOf( element ),
	reason
} );

const zIndexStatusOf = ( element: Element ) => {
	const style = getComputedStyle( element );
	if ( style.zIndex === "auto" ) {
		return { works: null, fix: "" };
	}
	if ( style.position === "static" && !flexOrGrid.test( parentDisplayOf( element ) ) ) {
		return { works: false, fix: "position: relative" };
	}
	return { works: true, fix: "" };
};

const coveringElementOf = ( element: Element, isOurs: ( element: Element ) => boolean ) => {
	const box = element.getBoundingClientRect();
	const x = box.left + box.width / 2;
	const y = box.top + box.height / 2;
	if ( box.width === 0 || box.height === 0 ) return null;
	const top = document.elementsFromPoint( x, y ).find( ( candidate ) => !isOurs( candidate ) );
	if ( !top || top === element || element.contains( top ) || top.contains( element ) ) {
		return null;
	}
	return layerOf( top, "" );
};

const maxScanned = 5000;
const maxCompetitors = 12;

const createsContext = ( element: Element ) => stackingReasonOf( element ) !== null;

const isStacked = ( element: Element ) => {
	const style = getComputedStyle( element );
	return style.zIndex !== "auto"
		&& ( style.position !== "static" || flexOrGrid.test( parentDisplayOf( element ) ) );
};

const nearestContextOf = ( element: Element ) => {
	for (
		let ancestor = parentAcrossShadows( element );
		ancestor;
		ancestor = parentAcrossShadows( ancestor )
	) {
		if ( createsContext( ancestor ) ) return ancestor;
	}
	return document.documentElement;
};

const levelOf = ( element: Element ) => {
	const zIndex = Number( getComputedStyle( element ).zIndex );
	return Number.isFinite( zIndex ) ? zIndex : 0;
};

const competitorsOf = ( element: Element, isOurs: ( element: Element ) => boolean ) => {
	const context = nearestContextOf( element );
	const found: Element[] = [];
	let scanned = 0;
	const walker = document.createTreeWalker( context, NodeFilter.SHOW_ELEMENT, {
		acceptNode: ( node ) => {
			if ( ++scanned > maxScanned ) return NodeFilter.FILTER_REJECT;
			if ( !( node instanceof Element ) || isOurs( node ) ) return NodeFilter.FILTER_REJECT;
			if ( node === element || isStacked( node ) || createsContext( node ) ) {
				found.push( node );
			}
			return createsContext( node ) && node !== context
				? NodeFilter.FILTER_REJECT
				: NodeFilter.FILTER_SKIP;
		}
	} );
	walker.nextNode();
	if ( !found.includes( element ) ) found.push( element );
	const ordered = found
		.map( ( candidate, order ) => ( { candidate, order, level: levelOf( candidate ) } ) )
		.sort( ( first, second ) => second.level - first.level || second.order - first.order );
	const shown = ordered.slice( 0, maxCompetitors );
	const self = ordered.find( ( { candidate } ) => candidate === element );
	if ( self && !shown.includes( self ) ) shown.push( self );
	return {
		total: ordered.length,
		rows: shown.map( ( { candidate } ) => ( {
			name: shortNameOf( candidate ),
			zIndex: zIndexOf( candidate ),
			isSelf: candidate === element
		} ) )
	};
};

export const frameContextOf = ( frame: Element ): StackingLayer =>
	layerOf( frame, stackingReasonOf( frame ) ?? "iframe" );

export const explainStacking = (
	element: Element,
	isOurs: ( element: Element ) => boolean
): StackingReport => {
	const contexts: StackingLayer[] = [];
	for (
		let ancestor = parentAcrossShadows( element );
		ancestor;
		ancestor = parentAcrossShadows( ancestor )
	) {
		const reason = stackingReasonOf( ancestor );
		if ( reason ) contexts.push( layerOf( ancestor, reason ) );
	}
	const competitors = competitorsOf( element, isOurs );
	return {
		competitors: competitors.rows,
		competitorCount: competitors.total,
		name: shortNameOf( element ),
		zIndex: zIndexOf( element ),
		...zIndexStatusOf( element ),
		ownContext: stackingReasonOf( element ),
		coveredBy: coveringElementOf( element, isOurs ),
		trappedIn: contexts.find( ( context ) => context.reason !== "the page root" ) ?? null,
		contexts
	};
};
