import type { Rect } from "./geometry";

export const overlayColors = {
	accent: "#6ea8fe",
	accentFill: "rgb(110 168 254 / 0.18)",
	labelBackground: "#1c1d21",
	labelText: "#e8e8ea",
	rulerBackground: "rgb(28 29 33 / 0.88)",
	rulerTick: "#9a9ca6",
	margin: "rgb(246 178 107 / 0.55)",
	border: "rgb(255 229 153 / 0.6)",
	padding: "rgb(147 196 125 / 0.55)",
	content: "rgb(111 168 220 / 0.55)",
	highlight: "rgb(255 99 132 / 0.35)",
	handleFill: "#ffffff",
	snap: "#ff2d7a",
	snapFill: "rgb(255 45 122 / 0.08)",
	snapHover: "rgb(255 45 122 / 0.55)",
	distance: "#f24822",
	pixels: "#a855f7"
};

export const overlayFont = "11px ui-monospace, SFMono-Regular, Menlo, monospace";

const labelPaddingX = 5;
const labelHeight = 16;
const labelRadius = 3;

export const drawLabel = (
	context: CanvasRenderingContext2D,
	text: string,
	centerX: number,
	centerY: number,
	background = overlayColors.labelBackground
) => {
	context.font = overlayFont;
	const labelWidth = context.measureText( text ).width + labelPaddingX * 2;
	const left = Math.max( 2, centerX - labelWidth / 2 );
	const top = Math.max( 2, centerY - labelHeight / 2 );
	context.fillStyle = background;
	context.beginPath();
	context.roundRect( left, top, labelWidth, labelHeight, labelRadius );
	context.fill();
	context.fillStyle = overlayColors.labelText;
	context.textAlign = "left";
	context.textBaseline = "middle";
	context.fillText( text, left + labelPaddingX, top + labelHeight / 2 + 0.5 );
};

export const fillRect = ( context: CanvasRenderingContext2D, rect: Rect, color: string ) => {
	context.fillStyle = color;
	context.fillRect( rect.left, rect.top, rect.width, rect.height );
};

export const strokeRect = ( context: CanvasRenderingContext2D, rect: Rect, color: string ) => {
	context.strokeStyle = color;
	context.lineWidth = 1;
	context.strokeRect(
		Math.round( rect.left ) + 0.5,
		Math.round( rect.top ) + 0.5,
		Math.round( rect.width ) - 1,
		Math.round( rect.height ) - 1
	);
};
