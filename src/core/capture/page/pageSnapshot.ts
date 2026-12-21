import type { CapturedDocument, DocumentFrame, FrameContent, PageBox, PageCapture, PageCaptureOptions, PageCaptureResult, PageDocument } from "../../../shared/capture/pageCapture";
import { htmlLengthOf, isCapturedDocument, maxFrameDepth, maxPageHtmlLength } from "../../../shared/capture/pageCapture";
import { sendRequest } from "../../../shared/protocol";
import { scanColors } from "../../color/colorScan";
import type { PixelSource } from "../../color/pixels";
import { pageSvgs } from "../markup/svgParts";
import { shootFullPage } from "./fullPageShot";
import { captureDocument } from "./pageCapture";
import { pageElementsOf } from "./pageElements";
import { pageAnimationsOf, paletteOf } from "./pageExtras";

export type PageSnapshotOptions = {
	isOurs: ( element: Element ) => boolean;
	pixels: PixelSource;
	holdStill: <Result>( work: () => Promise<Result> ) => Promise<Result>;
	askFrame: ( token: string, options: PageCaptureOptions ) => Promise<CapturedDocument | null>;
};

type Offset = { x: number; y: number };

const frameAnswerMs = 5000;
const thumbnailSide = 640;
const stillSide = 1200;
const stillEncoding = { type: "image/webp", quality: 0.9 };
const thumbnailEncoding = { type: "image/webp", quality: 0.85 };

const withinTime = <Result>( work: Promise<Result>, milliseconds: number ) =>
	new Promise<Result | null>( ( resolve ) => {
		const timer = setTimeout( () => resolve( null ), milliseconds );
		work.then(
			( result ) => {
				clearTimeout( timer );
				resolve( result );
			},
			() => {
				clearTimeout( timer );
				resolve( null );
			}
		);
	} );

const visiblePartOf = ( { left, top, width, height }: PageBox ): PageBox | null => {
	const clippedLeft = Math.max( left, 0 );
	const clippedTop = Math.max( top, 0 );
	const right = Math.min( left + width, innerWidth );
	const bottom = Math.min( top + height, innerHeight );
	return right - clippedLeft >= 1 && bottom - clippedTop >= 1
		? {
			left: clippedLeft,
			top: clippedTop,
			width: right - clippedLeft,
			height: bottom - clippedTop
		}
		: null;
};

const isWhollyVisible = ( box: PageBox ) => {
	const visible = visiblePartOf( box );
	return visible !== null && visible.width === box.width && visible.height === box.height;
};

const metaVersion = () =>
	document
		.querySelector( "meta[name='version' i]" )
		?.getAttribute( "content" )
		?.trim()
		.slice( 0, 120 ) ?? "";

export const capturePage = async (
	{ isOurs, pixels, holdStill, askFrame }: PageSnapshotOptions,
	options: PageCaptureOptions
): Promise<PageCapture> => {
	const top = await captureDocument( { isOurs, pixels, options } );
	const isShot = await pixels.refresh() !== null;
	const viewportBox = { left: 0, top: 0, width: innerWidth, height: innerHeight };
	const thumbnail = isShot
		? await pixels.crop( viewportBox, thumbnailSide, thumbnailEncoding )
		: null;
	const unreadableSheets = [ ...top.unreadableSheets ];

	const stillAt = async ( box: PageBox | null, offset: Offset ) => {
		if ( !box ) return null;
		const shifted = { ...box, left: box.left + offset.x, top: box.top + offset.y };
		return isWhollyVisible( shifted ) ? pixels.crop( shifted, stillSide, stillEncoding ) : null;
	};

	const resolveFrame = async (
		frame: DocumentFrame,
		offset: Offset,
		depth: number
	): Promise<FrameContent> => {
		const answer = frame.token && depth < maxFrameDepth
			? await withinTime( askFrame( frame.token, options ), frameAnswerMs )
			: null;
		if ( answer ) {
			const inner = frame.box
				? { x: offset.x + frame.box.left, y: offset.y + frame.box.top }
				: offset;
			return {
				kind: "document",
				document: await resolveDocument( answer, inner, depth + 1 )
			};
		}
		const still = await stillAt( frame.box, offset ) ?? frame.still;
		return still ? { kind: "still", image: still } : { kind: "empty" };
	};

	const resolveDocument = async (
		captured: CapturedDocument,
		offset: Offset,
		depth: number
	): Promise<PageDocument> => {
		if ( depth > 0 ) unreadableSheets.push( ...captured.unreadableSheets );
		const frames = await Promise.all(
			captured.frames.map( async ( frame ) => ( {
				marker: frame.marker,
				content: await resolveFrame( frame, offset, depth )
			} ) )
		);
		return { html: captured.html, assetUrls: captured.assetUrls, frames };
	};

	const pageDocument = await resolveDocument( top, { x: 0, y: 0 }, 0 );
	const fullPage = isShot
		? await holdStill( () => shootFullPage( pixels, isOurs ) ).catch( () => null )
		: null;
	return {
		document: pageDocument,
		url: location.href,
		title: document.title,
		build: metaVersion(),
		size: {
			width: document.documentElement.scrollWidth,
			height: document.documentElement.scrollHeight
		},
		viewport: { width: innerWidth, height: innerHeight, scrollX, scrollY },
		screenshot: fullPage?.image ?? null,
		screenshotHeight: fullPage?.height ?? 0,
		thumbnail,
		palette: paletteOf( scanColors( isOurs ) ),
		svgs: await pageSvgs(),
		animations: pageAnimationsOf(),
		elements: pageElementsOf( isOurs ),
		unreadableSheets: [ ...new Set( unreadableSheets ) ]
	};
};

const statusOf = ( result: PageCaptureResult ) => {
	if ( !result.saved ) return result.reason;
	if ( result.missingAssets === 0 ) return "Saved the page";
	return result.missingAssets === 1
		? "Saved the page without 1 asset"
		: `Saved the page without ${result.missingAssets} assets`;
};

export const createPageSaver = (
	{ onStatus, ...options }: Omit<PageSnapshotOptions, "askFrame"> & {
		onStatus: ( text: string ) => void;
	}
) => {
	let saving: Promise<PageCaptureResult> | null = null;
	const askFrame = async ( token: string, captureOptions: PageCaptureOptions ) => {
		const answer = await sendRequest( {
			type: "frameCapturePage",
			token,
			options: captureOptions
		} );
		return isCapturedDocument( answer ) ? answer : null;
	};
	const run = async (
		label: string,
		attachesProfile: boolean,
		captureOptions: PageCaptureOptions
	): Promise<PageCaptureResult> => {
		onStatus( "Capturing the page" );
		const page = await capturePage( { ...options, askFrame }, captureOptions ).catch( () =>
			null
		);
		const result: PageCaptureResult = !page
			? { saved: false, reason: "Couldn't capture the page" }
			: htmlLengthOf( page.document ) > maxPageHtmlLength
			? { saved: false, reason: "The page is too large to save" }
			: await sendRequest( { type: "savePage", page, label, attachesProfile } )
				?? { saved: false, reason: "Couldn't save the page" };
		onStatus( statusOf( result ) );
		return result;
	};
	return {
		save: (
			label: string,
			attachesProfile: boolean,
			captureOptions: PageCaptureOptions
		) => {
			saving ??= run( label, attachesProfile, captureOptions ).finally( () => {
				saving = null;
			} );
			return saving;
		}
	};
};
