import { boxModelOf } from "../../core/elements/boxModel";
import type { Rect } from "../../core/overlay/geometry";

export const snapKinds = [
	"border",
	"padding",
	"content",
	"margin",
	"outline",
	"pixels",
	"measurement",
	"grid",
	"center"
] as const;

export type SnapKind = typeof snapKinds[number];

export type SnapTarget = { rect: Rect; kind: SnapKind };

const outlineOf = ( element: Element, border: Rect ): Rect | null => {
	const style = getComputedStyle( element );
	const width = parseFloat( style.outlineWidth ) || 0;
	if ( style.outlineStyle === "none" || width <= 0 ) return null;
	const reach = width + ( parseFloat( style.outlineOffset ) || 0 );
	return {
		left: border.left - reach,
		top: border.top - reach,
		width: border.width + reach * 2,
		height: border.height + reach * 2
	};
};

const isSameRect = ( first: Rect, second: Rect ) =>
	first.left === second.left
	&& first.top === second.top
	&& first.width === second.width
	&& first.height === second.height;

const withoutDuplicates = ( targets: SnapTarget[] ) =>
	targets.filter( ( target, index ) =>
		!targets.slice( 0, index ).some( ( earlier ) => isSameRect( earlier.rect, target.rect ) )
	);

export const targetsOf = ( element: Element ): SnapTarget[] => {
	const { border, padding, content, margin } = boxModelOf( element );
	const outline = outlineOf( element, border );
	return withoutDuplicates( [
		{ rect: border, kind: "border" },
		{ rect: padding, kind: "padding" },
		{ rect: content, kind: "content" },
		{ rect: margin, kind: "margin" },
		...( outline ? [ { rect: outline, kind: "outline" as const } ] : [] )
	] );
};
