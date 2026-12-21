import type { PixelDiff } from "../library/pixelDiff";
import { diffPixels, outlineColor, outlineWidthOf, paintDifference } from "../library/pixelDiff";
import type { PixelComparison } from "../shared/engineJobs";
import { blobPixelsOf, contextOf } from "./images";

const outlineRegions = (
	context: OffscreenCanvasRenderingContext2D,
	{ width, regions }: PixelDiff
) => {
	const lineWidth = outlineWidthOf( width );
	context.strokeStyle = outlineColor;
	context.lineWidth = lineWidth;
	for ( const region of regions ) {
		context.strokeRect(
			region.left - lineWidth / 2,
			region.top - lineWidth / 2,
			region.width + lineWidth,
			region.height + lineWidth
		);
	}
};

export const comparePixels = async ( before: Blob, after: Blob ): Promise<PixelComparison> => {
	const [ first, second ] = await Promise.all( [
		blobPixelsOf( before ),
		blobPixelsOf( after )
	] );
	const diff = diffPixels( first, second );
	const canvas = new OffscreenCanvas( diff.width, diff.height );
	const context = contextOf( canvas );
	context.putImageData(
		new ImageData( paintDifference( second, diff ), diff.width, diff.height ),
		0,
		0
	);
	outlineRegions( context, diff );
	return {
		width: diff.width,
		height: diff.height,
		changed: diff.changed,
		regions: diff.regions,
		image: canvas.transferToImageBitmap()
	};
};
