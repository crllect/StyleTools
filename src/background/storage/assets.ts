import type { FetchedAsset } from "../../shared/capture/components";
import { dataUrlOf } from "../../shared/dataUrl";

const maxAssets = 24;
const maxAssetBytes = 1_500_000;
const fetchTimeoutMs = 8000;
const maxUrlLength = 2048;
const allowedType = /^(font\/|image\/)/;
const pageAllowedType = /^(font\/|image\/|video\/|audio\/)/;
const pageAssetBatch = 24;
const maxPageAssetBytes = 8_000_000;
const maxPageBytes = 40_000_000;
const typeByExtension: Record<string, string> = {
	woff2: "font/woff2",
	woff: "font/woff",
	ttf: "font/ttf",
	otf: "font/otf",
	svg: "image/svg+xml",
	png: "image/png",
	jpg: "image/jpeg",
	jpeg: "image/jpeg",
	webp: "image/webp",
	avif: "image/avif",
	gif: "image/gif",
	ico: "image/x-icon",
	webm: "video/webm",
	mp4: "video/mp4",
	m4v: "video/mp4",
	mp3: "audio/mpeg",
	ogg: "audio/ogg",
	wav: "audio/wav",
	m4a: "audio/mp4"
};

const extensionOf = ( url: string ) =>
	/\.([a-z\d]+)$/i.exec( new URL( url ).pathname )?.[1]?.toLowerCase() ?? "";

const typeOf = ( url: string, header: string | null ) => {
	const declared = header?.split( ";" )[0]?.trim().toLowerCase() ?? "";
	return allowedType.test( declared ) ? declared : typeByExtension[extensionOf( url )] ?? "";
};

const maxSourceBytes = 8_000_000;

const readCapped = async ( response: Response, maxBytes: number ) => {
	if ( Number( response.headers.get( "content-length" ) ?? 0 ) > maxBytes ) return null;
	const reader = response.body?.getReader();
	if ( !reader ) return null;
	const chunks: Uint8Array[] = [];
	let total = 0;
	for ( ;; ) {
		const { done, value } = await reader.read();
		if ( done ) break;
		total += value.length;
		if ( total > maxBytes ) {
			await reader.cancel();
			return null;
		}
		chunks.push( value );
	}
	const bytes = new Uint8Array( total );
	let offset = 0;
	for ( const chunk of chunks ) {
		bytes.set( chunk, offset );
		offset += chunk.length;
	}
	return bytes;
};

type AssetBytes = { url: string; type: string; bytes: Uint8Array<ArrayBuffer> };

const fetchAssetBytes = async (
	url: string,
	maxBytes: number,
	isAllowed: RegExp = allowedType
): Promise<AssetBytes | null> => {
	try {
		if ( !/^https?:\/\//.test( url ) ) return null;
		const response = await fetch( url, {
			credentials: "omit",
			signal: AbortSignal.timeout( fetchTimeoutMs )
		} );
		if ( !response.ok ) return null;
		const type = typeOf( url, response.headers.get( "content-type" ) );
		if ( !isAllowed.test( type ) ) return null;
		const bytes = await readCapped( response, maxBytes );
		return bytes ? { url, type, bytes } : null;
	} catch {
		return null;
	}
};

const fetchAsset = async ( url: string ): Promise<FetchedAsset | null> => {
	const fetched = await fetchAssetBytes( url, maxAssetBytes );
	return fetched
		? {
			url,
			type: fetched.type,
			size: fetched.bytes.length,
			data: dataUrlOf( fetched.type, fetched.bytes )
		}
		: null;
};

export const fetchPageAssets = async ( urls: string[] ) => {
	const wanted = [ ...new Set( urls ) ].filter( ( url ) => url.length <= maxUrlLength );
	const fetched: AssetBytes[] = [];
	let total = 0;
	for ( let start = 0; start < wanted.length && total < maxPageBytes; start += pageAssetBatch ) {
		const batch = await Promise.all(
			wanted
				.slice( start, start + pageAssetBatch )
				.map( ( url ) => fetchAssetBytes( url, maxPageAssetBytes, pageAllowedType ) )
		);
		for ( const asset of batch ) {
			if ( !asset || total + asset.bytes.length > maxPageBytes ) continue;
			total += asset.bytes.length;
			fetched.push( asset );
		}
	}
	return fetched;
};

export const fetchAssets = async ( urls: unknown ) => {
	if ( !Array.isArray( urls ) ) return [];
	const wanted = urls
		.filter( ( url ): url is string => typeof url === "string" && url.length <= maxUrlLength )
		.slice( 0, maxAssets );
	const fetched = await Promise.all( wanted.map( fetchAsset ) );
	return fetched.filter( ( asset ): asset is FetchedAsset => asset !== null );
};

export const fetchSource = async ( url: unknown ) => {
	try {
		if ( typeof url !== "string" || url.length > maxUrlLength || !/^https?:\/\//.test( url ) ) {
			return null;
		}
		const response = await fetch( url, {
			credentials: "omit",
			signal: AbortSignal.timeout( fetchTimeoutMs )
		} );
		if ( !response.ok ) return null;
		const bytes = await readCapped( response, maxSourceBytes );
		return bytes ? new TextDecoder().decode( bytes ) : null;
	} catch {
		return null;
	}
};
