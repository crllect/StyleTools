import { isRecord } from "../persistenceProtocol";
import type { ProfileData } from "../profile";
import { isFiniteNumber, isShortText, isTextList } from "../validate";
import type { CaptureAnimation } from "./captureAnimations";
import type { PageSvg } from "./components";
import type { PageElements } from "./pageCompare";
import type { FileRef, StoredFile } from "./storedCapture";

export type PageBox = { left: number; top: number; width: number; height: number };

export type DocumentFrame = {
	marker: number;
	token: string | null;
	box: PageBox | null;
	still: string | null;
};

export type PageCaptureOptions = {
	savesEdits: boolean;
	savesVideos: boolean;
	savesText: boolean;
	linksInNewTab: boolean;
};

export const defaultPageCaptureOptions: PageCaptureOptions = {
	savesEdits: false,
	savesVideos: false,
	savesText: false,
	linksInNewTab: true
};

export type CapturedDocument = {
	html: string;
	assetUrls: string[];
	frames: DocumentFrame[];
	unreadableSheets: string[];
};

export type FrameContent = { kind: "document"; document: PageDocument } | {
	kind: "still";
	image: string;
} | { kind: "empty" };

export type PageDocument = {
	html: string;
	assetUrls: string[];
	frames: { marker: number; content: FrameContent }[];
};

export type PaletteColor = { hex: string; share: number };

export type Viewport = { width: number; height: number; scrollX: number; scrollY: number };

export type PageCapture = {
	document: PageDocument;
	url: string;
	title: string;
	build: string;
	size: { width: number; height: number };
	viewport: Viewport;
	screenshot: string | null;
	screenshotHeight: number;
	thumbnail: string | null;
	palette: PaletteColor[];
	svgs: PageSvg[];
	animations: CaptureAnimation[];
	elements: PageElements;
	unreadableSheets: string[];
};

export type PageCaptureResult = { saved: true; id: string; missingAssets: number } | {
	saved: false;
	reason: string;
};

export type PageAsset = { name: string; url: string; type: string; size: number };

export type PageFacts = {
	label: string;
	build: string;
	size: { width: number; height: number };
	viewport: Viewport;
	screenshotHeight: number;
	palette: PaletteColor[];
	svgs: PageSvg[];
	animations: CaptureAnimation[];
	assets: PageAsset[];
	missingAssets: number;
	unreadableSheets: string[];
};

export type StoredPage = PageFacts & {
	screenshot: FileRef | null;
	thumbnail: FileRef | null;
	elements: FileRef;
	profile: FileRef | null;
};

export type NewPage = PageFacts & {
	screenshot: string | null;
	thumbnail: string | null;
	elements: PageElements;
	profile: ProfileData | null;
	assetFiles: StoredFile[];
};

export const maxFrameHtmlLength = 16_000_000;
export const maxPageHtmlLength = 48_000_000;
export const maxAssetUrls = 400;
export const maxDocumentFrames = 64;
export const maxFrameDepth = 8;
export const frameMarkerAttribute = "data-st-page-frame";
export const assetScheme = "st-asset:";
export const elementsFile = "elements.json";
export const profileFile = "profile.json";

const maxUrlLength = 2048;
const maxStillLength = 4_000_000;

const isBox = ( value: unknown ): value is PageBox =>
	isRecord( value )
	&& isFiniteNumber( value.left )
	&& isFiniteNumber( value.top )
	&& isFiniteNumber( value.width )
	&& isFiniteNumber( value.height );

const isDocumentFrame = ( value: unknown ): value is DocumentFrame =>
	isRecord( value )
	&& Number.isSafeInteger( value.marker )
	&& ( value.token === null || isShortText( value.token ) )
	&& ( value.box === null || isBox( value.box ) )
	&& ( value.still === null
		|| ( typeof value.still === "string"
			&& value.still.length <= maxStillLength
			&& value.still.startsWith( "data:image/" ) ) );

const isUrlList = ( value: unknown ): value is string[] =>
	Array.isArray( value )
	&& value.length <= maxAssetUrls
	&& value.every( ( url ) => typeof url === "string" && url.length <= maxUrlLength );

export const isPageCaptureOptions = ( value: unknown ): value is PageCaptureOptions =>
	isRecord( value )
	&& typeof value.savesEdits === "boolean"
	&& typeof value.savesVideos === "boolean"
	&& typeof value.savesText === "boolean"
	&& typeof value.linksInNewTab === "boolean";

export const isCapturedDocument = ( value: unknown ): value is CapturedDocument =>
	isRecord( value )
	&& typeof value.html === "string"
	&& value.html.length <= maxFrameHtmlLength
	&& isUrlList( value.assetUrls )
	&& Array.isArray( value.frames )
	&& value.frames.length <= maxDocumentFrames
	&& value.frames.every( isDocumentFrame )
	&& isTextList( value.unreadableSheets, maxAssetUrls );

const isFrameContent = ( value: unknown, depth: number ): value is FrameContent => {
	if ( !isRecord( value ) ) return false;
	if ( value.kind === "empty" ) return true;
	if ( value.kind === "still" ) return typeof value.image === "string";
	return value.kind === "document" && isPageDocument( value.document, depth + 1 );
};

export const isPageDocument = ( value: unknown, depth = 0 ): value is PageDocument =>
	depth <= maxFrameDepth
	&& isRecord( value )
	&& typeof value.html === "string"
	&& isUrlList( value.assetUrls )
	&& Array.isArray( value.frames )
	&& value.frames.length <= maxDocumentFrames
	&& value.frames.every( ( frame ) =>
		isRecord( frame )
		&& Number.isSafeInteger( frame.marker )
		&& isFrameContent( frame.content, depth )
	);

export const isPageCapture = ( value: unknown ): value is PageCapture =>
	isRecord( value )
	&& isPageDocument( value.document )
	&& typeof value.url === "string"
	&& typeof value.title === "string"
	&& typeof value.build === "string"
	&& isRecord( value.size )
	&& isRecord( value.viewport )
	&& isFiniteNumber( value.screenshotHeight )
	&& Array.isArray( value.palette )
	&& Array.isArray( value.svgs )
	&& Array.isArray( value.animations )
	&& isRecord( value.elements )
	&& Array.isArray( value.unreadableSheets );

export const documentsOf = ( document: PageDocument ): PageDocument[] => [
	document,
	...document.frames.flatMap( ( { content } ) =>
		content.kind === "document" ? documentsOf( content.document ) : []
	)
];

export const htmlLengthOf = ( document: PageDocument ) =>
	documentsOf( document ).reduce( ( total, { html } ) => total + html.length, 0 );

export const assetUrlsOf = ( document: PageDocument ) => [
	...new Set( documentsOf( document ).flatMap( ( { assetUrls } ) => assetUrls ) )
];

export const escapeAttribute = ( text: string ) =>
	text.replaceAll( "&", "&amp;" ).replaceAll( "\"", "&quot;" );

const urlToken = /https?:\/\/(?:(?!&quot;)[^\s"'()<>\\])+/g;
const escapedAmpersand = /&amp;/g;

const joinedUrls = /,(?=https?:\/\/)/;

const replacedUrl = ( token: string, replacementOf: ReadonlyMap<string, string> ) => {
	const url = token.replace( escapedAmpersand, "&" );
	const exact = replacementOf.get( token ) ?? replacementOf.get( url );
	if ( exact ) return exact;
	const trimmed = url.replace( /,+$/, "" );
	const replacement = replacementOf.get( trimmed );
	return replacement ? `${replacement}${url.slice( trimmed.length )}` : token;
};

export const replaceAssetUrls = ( html: string, replacementOf: ReadonlyMap<string, string> ) =>
	replacementOf.size === 0 ? html : html.replace( urlToken, ( token ) =>
		token
			.split( joinedUrls )
			.map( ( part ) => replacedUrl( part, replacementOf ) )
			.join( "," ) );

const stillDocumentOf = ( image: string ) =>
	"<!doctype html><meta charset=\"utf-8\"><style>html, body { margin: 0; height: 100%; "
	+ "overflow: hidden; } img { display: block; width: 100%; height: 100%; }</style>"
	+ `<img src="${escapeAttribute( image )}" alt="">`;

const markerPattern = new RegExp( ` ${frameMarkerAttribute}="(\\d+)"`, "g" );

export const assembleDocument = (
	document: PageDocument,
	replacementOf: ReadonlyMap<string, string>
): string => {
	const contentOf = new Map(
		document.frames.map( ( { marker, content } ) => [ marker, content ] )
	);
	return replaceAssetUrls( document.html, replacementOf ).replace(
		markerPattern,
		( _match, marker: string ) => {
			const content = contentOf.get( Number( marker ) );
			if ( content?.kind === "document" ) {
				return ` srcdoc="${
					escapeAttribute( assembleDocument( content.document, replacementOf ) )
				}"`;
			}
			if ( content?.kind === "still" ) {
				return ` srcdoc="${escapeAttribute( stillDocumentOf( content.image ) )}"`;
			}
			return "";
		}
	);
};

const assetReference = /st-asset:([a-z\d][\w.-]*)/gi;

export const assetPlaceholderOf = ( name: string ) => `${assetScheme}${name}`;

export const assetNamesIn = ( html: string ) => [
	...new Set( [ ...html.matchAll( assetReference ) ].flatMap( ( [ , name ] ) => name ?? [] ) )
];

export const inlineAssets = ( html: string, dataUrlOf: ReadonlyMap<string, string> ) =>
	html.replace(
		assetReference,
		( reference, name: string ) => dataUrlOf.get( name ) ?? reference
	);

const typeExtensions: Record<string, string> = {
	"font/woff2": "woff2",
	"font/woff": "woff",
	"font/ttf": "ttf",
	"font/otf": "otf",
	"image/svg+xml": "svg",
	"image/png": "png",
	"image/jpeg": "jpg",
	"image/webp": "webp",
	"image/avif": "avif",
	"image/gif": "gif",
	"image/x-icon": "ico",
	"image/vnd.microsoft.icon": "ico",
	"video/webm": "webm",
	"video/mp4": "mp4",
	"audio/mpeg": "mp3",
	"audio/ogg": "ogg"
};

const maxStemLength = 60;

const stemOf = ( url: string ) => {
	const last = URL.canParse( url )
		? decodeURIComponent( new URL( url ).pathname.split( "/" ).pop() ?? "" )
		: "";
	const dot = last.lastIndexOf( "." );
	return ( dot > 0 ? last.slice( 0, dot ) : last )
		.toLowerCase()
		.replace( /[^a-z\d]+/g, "-" )
		.replace( /^-+|-+$/g, "" )
		.slice( 0, maxStemLength )
		.replace( /-+$/, "" ) || "asset";
};

export const assetNameOf = ( url: string, type: string, taken: Set<string> ) => {
	const stem = stemOf( url );
	const extension = typeExtensions[type] ?? "bin";
	let name = `${stem}.${extension}`;
	for ( let count = 2; taken.has( name ); count++ ) name = `${stem}-${count}.${extension}`;
	taken.add( name );
	return name;
};
