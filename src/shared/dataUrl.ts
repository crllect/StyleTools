export type DecodedData = { type: string; bytes: Uint8Array<ArrayBuffer> };

const chunkLength = 0x8000;
const fallbackType = "application/octet-stream";

export const base64Of = ( bytes: Uint8Array ) => {
	let binary = "";
	for ( let index = 0; index < bytes.length; index += chunkLength ) {
		binary += String.fromCharCode( ...bytes.subarray( index, index + chunkLength ) );
	}
	return btoa( binary );
};

export const dataUrlOf = ( type: string, bytes: Uint8Array ) =>
	`data:${type};base64,${base64Of( bytes )}`;

const bytesOfBase64 = ( text: string ) => {
	const binary = atob( text );
	const bytes = new Uint8Array( binary.length );
	for ( let index = 0; index < binary.length; index++ ) bytes[index] = binary.charCodeAt( index );
	return bytes;
};

export const bytesOfDataUrl = ( url: string ): DecodedData | null => {
	if ( !url.startsWith( "data:" ) ) return null;
	const comma = url.indexOf( "," );
	if ( comma < 0 ) return null;
	const header = url.slice( 5, comma );
	const payload = url.slice( comma + 1 );
	const type = header.split( ";" )[0]?.trim().toLowerCase() || fallbackType;
	try {
		const bytes = header.endsWith( ";base64" )
			? bytesOfBase64( payload )
			: new TextEncoder().encode( decodeURIComponent( payload ) );
		return { type, bytes };
	} catch {
		return null;
	}
};
