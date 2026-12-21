import { listRuns, readRunFile } from "../../library/archive";
import { announceLibraryChange } from "../../library/changes";
import { displayTitleOf, hostOf } from "../../library/model";
import { addEntry } from "../../library/store";
import { assetPath } from "../../shared/capture/components";
import type { NewPage, PageAsset, PageCapture, PageCaptureOptions, PageCaptureResult } from "../../shared/capture/pageCapture";
import { assembleDocument, assetNameOf, assetPlaceholderOf, assetUrlsOf, htmlLengthOf, isCapturedDocument, maxPageHtmlLength } from "../../shared/capture/pageCapture";
import type { StoredFile } from "../../shared/capture/storedCapture";
import type { ProfileData } from "../../shared/profile";
import type { FrameRequestOf } from "../../shared/protocol";
import { frameIdOfToken } from "../frameIds";
import { fetchPageAssets } from "./assets";

const maxLabelLength = 120;

export const captureFrameDocument = async (
	tabId: number,
	token: string,
	options: PageCaptureOptions
) => {
	const frameId = await frameIdOfToken( tabId, token );
	if ( frameId === null ) return null;
	const request: FrameRequestOf<"frame:capturePage"> = {
		type: "frame:capturePage",
		token,
		options
	};
	const answer: unknown = await chrome
		.tabs
		.sendMessage( tabId, request, { frameId } )
		.catch( () => null );
	return isCapturedDocument( answer ) ? answer : null;
};

const latestProfileOf = async ( url: string ): Promise<ProfileData | null> => {
	const site = URL.canParse( url ) ? new URL( url ).hostname : "";
	const [ latest ] = ( await listRuns( site ).catch( () => [] ) ).filter( ( run ) =>
		run.kind === "profile"
	);
	if ( !latest ) return null;
	const text = await readRunFile( site, "profile", latest.id, "profile.json" ).catch( () =>
		null
	);
	return text ? JSON.parse( text ) as ProfileData : null;
};

const embeddedAssetsOf = async ( urls: string[] ) => {
	const fetched = await fetchPageAssets( urls );
	const taken = new Set<string>();
	const assets: PageAsset[] = [];
	const assetFiles: StoredFile[] = [];
	const replacementOf = new Map<string, string>();
	for ( const { url, type, bytes } of fetched ) {
		const name = assetNameOf( url, type, taken );
		assets.push( { name, url, type, size: bytes.length } );
		assetFiles.push( { path: assetPath( name ), blob: new Blob( [ bytes ], { type } ) } );
		replacementOf.set( url, assetPlaceholderOf( name ) );
	}
	return { assets, assetFiles, replacementOf, missingAssets: urls.length - fetched.length };
};

export const savePage = async (
	page: PageCapture,
	label: string,
	attachesProfile: boolean
): Promise<PageCaptureResult> => {
	if ( htmlLengthOf( page.document ) > maxPageHtmlLength ) {
		return { saved: false, reason: "The page is too large to save" };
	}
	const { assets, assetFiles, replacementOf, missingAssets } = await embeddedAssetsOf(
		assetUrlsOf( page.document )
	);
	const html = assembleDocument( page.document, replacementOf );
	const details: NewPage = {
		label: label.trim().slice( 0, maxLabelLength ),
		build: page.build,
		size: page.size,
		viewport: page.viewport,
		screenshotHeight: page.screenshot ? page.screenshotHeight : 0,
		palette: page.palette,
		svgs: page.svgs,
		animations: page.animations,
		assets,
		missingAssets,
		unreadableSheets: page.unreadableSheets,
		screenshot: page.screenshot,
		thumbnail: page.thumbnail,
		elements: page.elements,
		profile: attachesProfile ? await latestProfileOf( page.url ) : null,
		assetFiles
	};
	const title = displayTitleOf( page.title );
	const entry = await addEntry( {
		name: `Page - ${title || hostOf( page.url ) || "untitled"}`,
		category: "Page",
		html: "",
		css: "",
		size: page.size,
		sourceUrl: page.url,
		sourceTitle: title,
		component: null,
		screen: null,
		tokens: null,
		recording: null,
		page: details
	}, html );
	announceLibraryChange();
	return { saved: true, id: entry.id, missingAssets };
};
