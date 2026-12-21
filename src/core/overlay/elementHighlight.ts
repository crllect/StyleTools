import { boxModelOf, drawBoxModelOf } from "../elements/boxModel";
import { shortNameOf } from "../selectors/selector";
import type { Rect } from "./geometry";
import { drawLabel, overlayColors } from "./overlayDrawing";

const labelOffset = 12;

export const drawBoxModel = ( context: CanvasRenderingContext2D, element: Element ) =>
	drawBoxModelOf( context, boxModelOf( element ), shortNameOf( element ) );

export const drawRectHighlight = (
	context: CanvasRenderingContext2D,
	{ left, top, width, height }: Rect,
	label: string
) => {
	context.fillStyle = overlayColors.highlight;
	context.fillRect( left, top, width, height );
	drawLabel( context, label, left + width / 2, top - labelOffset );
};

export const drawElementHighlight = ( context: CanvasRenderingContext2D, element: Element ) =>
	drawRectHighlight( context, element.getBoundingClientRect(), shortNameOf( element ) );
