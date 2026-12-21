import type { ViewportSize } from "../../core/overlay/overlay";

const baselineColor = "rgb(0 170 255 / 0.35)";

export const drawBaselineGrid = (
	context: CanvasRenderingContext2D,
	viewport: ViewportSize,
	step: number
) => {
	if ( step < 2 ) return;
	context.fillStyle = baselineColor;
	const firstRow = step - ( window.scrollY % step );
	for ( let y = firstRow; y < viewport.height; y += step ) {
		context.fillRect( 0, Math.round( y ), viewport.width, 1 );
	}
	const firstColumn = step - ( window.scrollX % step );
	for ( let x = firstColumn; x < viewport.width; x += step ) {
		context.fillRect( Math.round( x ), 0, 1, viewport.height );
	}
};
