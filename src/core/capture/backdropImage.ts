import type { BackdropImage } from "../../shared/capture/components";
import { previewPadding } from "../../shared/capture/components";
import type { PixelSource } from "../color/pixels";
import type { Rect } from "../overlay/geometry";
import { overrideInlineStyle } from "../styles/inlineStyle";

type Restore = () => unknown;

const paddedVisibleRect = ( { left, top, width, height }: Rect ) => {
	const paddedLeft = Math.max( left - previewPadding, 0 );
	const paddedTop = Math.max( top - previewPadding, 0 );
	const right = Math.min( left + width + previewPadding, window.innerWidth );
	const bottom = Math.min( top + height + previewPadding, window.innerHeight );
	return {
		left: paddedLeft,
		top: paddedTop,
		width: right - paddedLeft,
		height: bottom - paddedTop
	};
};

const whileHidden = async <Result>( hide: () => Promise<Restore>, read: () => Promise<Result> ) => {
	const restore = await hide();
	try {
		return await read();
	} finally {
		await restore();
	}
};

export const backdropImageOfBox = async (
	box: Rect,
	pixels: PixelSource,
	hide: () => Promise<Restore>
): Promise<BackdropImage | null> => {
	const rect = paddedVisibleRect( box );
	if ( rect.width < 1 || rect.height < 1 ) return null;
	const src = await whileHidden( hide, async () => {
		await pixels.refresh();
		return pixels.crop( rect );
	} );
	return src
		? {
			src,
			left: box.left - rect.left,
			top: box.top - rect.top,
			width: rect.width,
			height: rect.height
		}
		: null;
};

export const backdropImageOf = ( element: Element, pixels: PixelSource ) =>
	backdropImageOfBox(
		element.getBoundingClientRect(),
		pixels,
		async () => overrideInlineStyle( element, { opacity: "0" } )
	);
