import { flatParentOf } from "../markup/flatTree";

export type Sizing = "Fixed" | "Hug" | "Fill";

const sizeTolerance = 1;

const pixels = ( value: string ) => parseFloat( value ) || 0;

const isFlex = ( display: string ) => display.includes( "flex" );

const contentExtentOf = ( element: Element ) => {
	const range = document.createRange();
	range.selectNodeContents( element );
	const rects = [
		...[ ...element.children ].map( ( child ) => child.getBoundingClientRect() ),
		range.getBoundingClientRect()
	]
		.filter( ( rect ) => rect.width > 0 || rect.height > 0 );
	if ( rects.length === 0 ) return { width: 0, height: 0 };
	return {
		width: Math.max( ...rects.map( ( rect ) => rect.right ) )
			- Math.min( ...rects.map( ( rect ) => rect.left ) ),
		height: Math.max( ...rects.map( ( rect ) => rect.bottom ) )
			- Math.min( ...rects.map( ( rect ) => rect.top ) )
	};
};

const insetsOf = ( style: CSSStyleDeclaration, axis: "width" | "height" ) =>
	axis === "width"
		? pixels( style.paddingLeft )
			+ pixels( style.paddingRight )
			+ pixels( style.borderLeftWidth )
			+ pixels( style.borderRightWidth )
		: pixels( style.paddingTop )
			+ pixels( style.paddingBottom )
			+ pixels( style.borderTopWidth )
			+ pixels( style.borderBottomWidth );

const hugsContent = ( element: Element, style: CSSStyleDeclaration, axis: "width" | "height" ) => {
	const size = element.getBoundingClientRect()[axis];
	return Math.abs( size - contentExtentOf( element )[axis] - insetsOf( style, axis ) )
		<= sizeTolerance;
};

const stretchesAcross = ( style: CSSStyleDeclaration, parentStyle: CSSStyleDeclaration ) =>
	style.alignSelf === "stretch"
	|| ( style.alignSelf === "auto" && [ "stretch", "normal" ]
		.includes( parentStyle.alignItems ) );

const flexSizing = (
	style: CSSStyleDeclaration,
	parentStyle: CSSStyleDeclaration,
	axis: "width" | "height"
): Sizing | null => {
	if ( !isFlex( parentStyle.display ) ) return null;
	const isMainAxis = parentStyle.flexDirection.startsWith( "row" ) === ( axis === "width" );
	if ( isMainAxis && pixels( style.flexGrow ) > 0 ) return "Fill";
	if ( !isMainAxis && stretchesAcross( style, parentStyle ) ) return "Fill";
	return null;
};

const fillsParentWidth = (
	element: Element,
	style: CSSStyleDeclaration,
	parentStyle: CSSStyleDeclaration
) => {
	const parent = flatParentOf( element );
	if (
		!parent || style.display !== "block" || style
				.position === "absolute" || style
				.position === "fixed"
	) return false;
	const available = parent.clientWidth
		- pixels( parentStyle.paddingLeft )
		- pixels( parentStyle.paddingRight );
	const outer = element.getBoundingClientRect().width
		+ pixels( style.marginLeft )
		+ pixels( style.marginRight );
	return Math.abs( outer - available ) <= sizeTolerance;
};

export const sizingOf = (
	element: Element,
	style: CSSStyleDeclaration,
	parentStyle: CSSStyleDeclaration | null,
	axis: "width" | "height"
): Sizing => {
	const fromFlex = parentStyle ? flexSizing( style, parentStyle, axis ) : null;
	if ( fromFlex ) return fromFlex;
	if ( style.display === "inline" ) return "Hug";
	if ( axis === "width" && parentStyle && fillsParentWidth( element, style, parentStyle ) ) {
		return "Fill";
	}
	return hugsContent( element, style, axis ) ? "Hug" : "Fixed";
};
