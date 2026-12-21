import type { Rect } from "../overlay/geometry";
import { drawLabel, overlayColors } from "../overlay/overlayDrawing";
import type { BoxQuads, Quad } from "./transforms";
import { traceQuad } from "./transforms";
import { roundTo } from "./units";

type Edges = { top: number; right: number; bottom: number; left: number };

export type BoxModel = { margin: Rect; border: Rect; padding: Rect; content: Rect };

const labelOffset = 12;

const readEdges = ( style: CSSStyleDeclaration, prefix: string, suffix = "" ): Edges => {
	const edge = ( side: string ) =>
		parseFloat( style.getPropertyValue( `${prefix}-${side}${suffix}` ) ) || 0;
	return {
		top: edge( "top" ),
		right: edge( "right" ),
		bottom: edge( "bottom" ),
		left: edge( "left" )
	};
};

const inset = ( rect: Rect, edges: Edges ): Rect => ( {
	left: rect.left + edges.left,
	top: rect.top + edges.top,
	width: rect.width - edges.left - edges.right,
	height: rect.height - edges.top - edges.bottom
} );

const outset = ( rect: Rect, edges: Edges ): Rect =>
	inset( rect, {
		top: -edges.top,
		right: -edges.right,
		bottom: -edges.bottom,
		left: -edges.left
	} );

export const boxModelOf = ( element: Element ): BoxModel => {
	const style = getComputedStyle( element );
	const { left, top, width, height } = element.getBoundingClientRect();
	const border: Rect = { left, top, width, height };
	const padding = inset( border, readEdges( style, "border", "-width" ) );
	return {
		margin: outset( border, readEdges( style, "margin" ) ),
		border,
		padding,
		content: inset( padding, readEdges( style, "padding" ) )
	};
};

const fillRing = ( context: CanvasRenderingContext2D, outer: Rect, inner: Rect, color: string ) => {
	context.fillStyle = color;
	context.beginPath();
	context.rect( outer.left, outer.top, outer.width, outer.height );
	context.rect( inner.left, inner.top, inner.width, inner.height );
	context.fill( "evenodd" );
};

export const shiftBoxModel = (
	box: BoxModel,
	{ x, y }: { x: number; y: number },
	scale: { x: number; y: number } = { x: 1, y: 1 }
): BoxModel => {
	const shift = ( rect: Rect ): Rect => ( {
		left: rect.left * scale.x + x,
		top: rect.top * scale.y + y,
		width: rect.width * scale.x,
		height: rect.height * scale.y
	} );
	return {
		margin: shift( box.margin ),
		border: shift( box.border ),
		padding: shift( box.padding ),
		content: shift( box.content )
	};
};

const fillQuadRing = (
	context: CanvasRenderingContext2D,
	outer: Quad,
	inner: Quad | null,
	color: string
) => {
	context.fillStyle = color;
	context.beginPath();
	traceQuad( context, outer );
	if ( inner ) traceQuad( context, inner );
	context.fill( "evenodd" );
};

const topCenterOf = ( quad: Quad ) => {
	const top = Math.min( ...quad.map( ( corner ) => corner.y ) );
	const bottom = Math.max( ...quad.map( ( corner ) => corner.y ) );
	const center = quad.reduce( ( sum, corner ) => sum + corner.x, 0 ) / quad.length;
	return { top, bottom, center };
};

export const drawBoxModelOf = (
	context: CanvasRenderingContext2D,
	box: BoxModel,
	name: string,
	quads: BoxQuads | null = null
) => {
	const { margin, border, padding, content } = box;
	if ( quads ) {
		fillQuadRing( context, quads.margin, quads.border, overlayColors.margin );
		fillQuadRing( context, quads.border, quads.padding, overlayColors.border );
		fillQuadRing( context, quads.padding, quads.content, overlayColors.padding );
		fillQuadRing( context, quads.content, null, overlayColors.content );
		const { top, bottom, center } = topCenterOf( quads.margin );
		drawLabel(
			context,
			`${name}  ${roundTo( border.width, 1 )} × ${roundTo( border.height, 1 )}`,
			center,
			top > labelOffset * 2 ? top - labelOffset : bottom + labelOffset
		);
		return;
	}
	fillRing( context, margin, border, overlayColors.margin );
	fillRing( context, border, padding, overlayColors.border );
	fillRing( context, padding, content, overlayColors.padding );
	context.fillStyle = overlayColors.content;
	context.fillRect( content.left, content.top, content.width, content.height );
	drawLabel(
		context,
		`${name}  ${roundTo( border.width, 1 )} × ${roundTo( border.height, 1 )}`,
		border.left + border.width / 2,
		margin.top > labelOffset * 2
			? margin.top - labelOffset
			: margin.top + margin.height + labelOffset
	);
};
