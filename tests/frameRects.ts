import type { Frame } from "playwright";
import { eventually } from "./harness.ts";

export type PageRect = { left: number; top: number; width: number; height: number };

type InPanel = <Result>( body: string ) => Promise<Result>;

type Rgba = number[];

const searchRadius = 2;
const frameAttachMs = 10_000;

const hasNavigated = ( url: string ) => url !== "" && url !== "about:blank";

export const loadedFrameAt = async ( parent: Frame, selector: string ) => {
	const handle = await parent.waitForSelector( selector );
	const frame = await eventually( () => handle.contentFrame(), Boolean, frameAttachMs );
	if ( !frame ) throw new Error( `No frame at ${selector}` );
	await eventually( async () => frame.url(), hasNavigated, frameAttachMs );
	await frame.waitForLoadState();
	return frame;
};

export const rectIn = ( frame: Frame, selector: string ) =>
	frame.evaluate<PageRect>( `( () => {
		const { left, top, width, height } = document.querySelector( ${
		JSON.stringify( selector )
	} ).getBoundingClientRect();
		return { left, top, width, height };
	} )()` );

export const contentRectIn = ( frame: Frame, selector: string ) =>
	frame.evaluate<PageRect>( `( () => {
		const element = document.querySelector( ${JSON.stringify( selector )} );
		const { left, top } = element.getBoundingClientRect();
		const style = getComputedStyle( element );
		return {
			left: left + parseFloat( style.borderLeftWidth ),
			top: top + parseFloat( style.borderTopWidth ),
			width: element.clientWidth,
			height: element.clientHeight
		};
	} )()` );

export const placedIn = ( outer: PageRect, inner: PageRect, scale = 1 ): PageRect => ( {
	left: outer.left + inner.left * scale,
	top: outer.top + inner.top * scale,
	width: inner.width * scale,
	height: inner.height * scale
} );

export const overlayPixelsNear = ( inPanel: InPanel, x: number, y: number ) =>
	inPanel<Rgba[]>( `
		const canvas = panel.querySelector( "canvas.overlay" );
		const scale = canvas.width / canvas.clientWidth;
		const context = canvas.getContext( "2d" );
		const pixels = [];
		for ( let dy = -${searchRadius}; dy <= ${searchRadius}; dy++ ) {
			for ( let dx = -${searchRadius}; dx <= ${searchRadius}; dx++ ) {
				pixels.push( [ ...context.getImageData( ( ${x} + dx ) * scale, ( ${y} + dy ) * scale, 1, 1 ).data ] );
			}
		}
		return pixels;
	` );

export const isAccent = ( [ red = 0, green = 0, blue = 0, alpha = 0 ]: Rgba ) =>
	alpha > 150 && blue > 200 && red > 70 && red < 160 && green > 130 && green < 210;

export const isDistanceRed = ( [ red = 0, green = 0, blue = 0, alpha = 0 ]: Rgba ) =>
	alpha > 150 && red > 200 && green < 110 && blue < 80;

export const hasColorNear = async (
	inPanel: InPanel,
	x: number,
	y: number,
	isColor: ( pixel: Rgba ) => boolean
) => ( await overlayPixelsNear( inPanel, Math.round( x ), Math.round( y ) ) ).some( isColor );

export const edgeMidpoints = ( { left, top, width, height }: PageRect ) => ( {
	left: { x: left, y: top + height / 2 },
	right: { x: left + width, y: top + height / 2 },
	top: { x: left + width / 2, y: top }
} );
