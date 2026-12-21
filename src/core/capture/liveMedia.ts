import type { CaptureAsset } from "../../shared/capture/components";
import { assetPath } from "../../shared/capture/components";
import { bytesOfDataUrl } from "../../shared/dataUrl";
import type { PixelSource } from "../color/pixels";
import { htmlElement } from "../html";
import { flatElementsOf } from "./markup/flatTree";

export type Stills = ReadonlyMap<Element, string>;

type LiveMedia = HTMLCanvasElement | HTMLVideoElement | HTMLIFrameElement;

type Drawn = { dataUrl: string; isUniform: boolean; isClear: boolean };

const maxStillSide = 1200;
const maxStills = 24;
const maxStillsLength = 2_000_000;
const frameWaitMs = 100;
const encoding = { type: "image/webp", quality: 0.9 };
const haveCurrentData = 2;

const isLiveMedia = ( element: Element ): element is LiveMedia =>
	element instanceof HTMLCanvasElement
	|| element instanceof HTMLVideoElement
	|| element instanceof HTMLIFrameElement;

const scaledSize = ( width: number, height: number ) => {
	const shrink = Math.min( 1, maxStillSide / Math.max( width, height, 1 ) );
	return {
		width: Math.max( 1, Math.round( width * shrink ) ),
		height: Math.max( 1, Math.round( height * shrink ) )
	};
};

const sourceSizeOf = ( media: HTMLCanvasElement | HTMLVideoElement ) =>
	media instanceof HTMLVideoElement
		? { width: media.videoWidth, height: media.videoHeight }
		: { width: media.width, height: media.height };

const pixelFacts = ( data: Uint8ClampedArray ) => {
	let isUniform = true;
	let isClear = true;
	for ( let index = 0; index < data.length; index += 4 ) {
		if ( data[index + 3] !== 0 ) isClear = false;
		if (
			isUniform
			&& ( data[index] !== data[0]
				|| data[index + 1] !== data[1]
				|| data[index + 2] !== data[2]
				|| data[index + 3] !== data[3] )
		) {
			isUniform = false;
		}
		if ( !isUniform && !isClear ) break;
	}
	return { isUniform, isClear };
};

const drawnStillOf = ( media: HTMLCanvasElement | HTMLVideoElement ): Drawn | null => {
	if ( media instanceof HTMLVideoElement && media.readyState < haveCurrentData ) return null;
	const source = sourceSizeOf( media );
	if ( source.width === 0 || source.height === 0 ) return null;
	const { width, height } = scaledSize( source.width, source.height );
	const canvas = htmlElement( "canvas" );
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext( "2d", { willReadFrequently: true } );
	if ( !context ) return null;
	try {
		context.drawImage( media, 0, 0, width, height );
		const facts = pixelFacts( context.getImageData( 0, 0, width, height ).data );
		return { dataUrl: canvas.toDataURL( encoding.type, encoding.quality ), ...facts };
	} catch {
		return null;
	}
};

const inNextFrame = <Result>( work: () => Result ) =>
	new Promise<Result>( ( resolve ) => {
		let isDone = false;
		const run = () => {
			if ( isDone ) return;
			isDone = true;
			resolve( work() );
		};
		requestAnimationFrame( run );
		setTimeout( run, frameWaitMs );
	} );

const isInViewport = ( { left, top, right, bottom, width, height }: DOMRect ) =>
	width > 0
	&& height > 0
	&& left >= 0
	&& top >= 0
	&& right <= innerWidth
	&& bottom <= innerHeight;

const croppedStillOf = async ( element: Element, pixels: PixelSource ) => {
	const box = element.getBoundingClientRect();
	return isInViewport( box ) ? pixels.crop( box, maxStillSide, encoding ) : null;
};

const isKept = ( drawn: Drawn | null ) => drawn !== null && !drawn.isUniform;

export const stillsOf = async ( root: Element, pixels: PixelSource | null ): Promise<Stills> => {
	const media = flatElementsOf( root ).filter( isLiveMedia ).slice( 0, maxStills );
	if ( media.length === 0 ) return new Map();
	const drawn = await inNextFrame( () =>
		new Map(
			media.map( ( element ) => [
				element,
				element instanceof HTMLIFrameElement ? null : drawnStillOf( element )
			] )
		)
	);
	const needsPixels = pixels
		? media.filter( ( element ) => !isKept( drawn.get( element ) ?? null ) )
		: [];
	if ( pixels && needsPixels.length > 0 ) await pixels.refresh();
	const stillOf = async ( element: LiveMedia ) => {
		const own = drawn.get( element ) ?? null;
		const ownStill = own && !own.isClear ? own.dataUrl : null;
		if ( isKept( own ) || !pixels ) return ownStill;
		return await croppedStillOf( element, pixels ) ?? ownStill;
	};
	const stills = new Map<Element, string>();
	let length = 0;
	for ( const element of media ) {
		const still = await stillOf( element );
		if ( !still || length + still.length > maxStillsLength ) continue;
		length += still.length;
		stills.set( element, still );
	}
	return stills;
};

const stillStems: Record<string, string> = { canvas: "canvas", video: "video", iframe: "frame" };

const extensionsByType: Record<string, string> = { "image/webp": "webp", "image/png": "png" };

const uniqueStillName = ( stem: string, extension: string, taken: Set<string> ) => {
	let name = `${stem}.${extension}`;
	for ( let count = 2; taken.has( name ); count++ ) name = `${stem}-${count}.${extension}`;
	taken.add( name );
	return name;
};

export type StillAssets = { pathOf: ReadonlyMap<Element, string>; assets: CaptureAsset[] };

export const stillAssetsOf = ( stills: Stills ): StillAssets => {
	const taken = new Set<string>();
	const pathOf = new Map<Element, string>();
	const assets: CaptureAsset[] = [];
	for ( const [ element, dataUrl ] of stills ) {
		const decoded = bytesOfDataUrl( dataUrl );
		if ( !decoded ) continue;
		const stem = stillStems[element.localName] ?? "still";
		const name = uniqueStillName( stem, extensionsByType[decoded.type] ?? "png", taken );
		pathOf.set( element, assetPath( name ) );
		assets.push( {
			name,
			kind: "image",
			type: decoded.type,
			size: decoded.bytes.length,
			source: `${stem} still`,
			data: dataUrl
		} );
	}
	return { pathOf, assets };
};
