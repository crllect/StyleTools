import { dataUrlOf } from "../shared/dataUrl";

export const bitmapOf = async ( dataUrl: string ) =>
	createImageBitmap( await ( await fetch( dataUrl ) ).blob() );

export const contextOf = ( canvas: OffscreenCanvas ) => {
	const context = canvas.getContext( "2d" );
	if ( !context ) throw new Error( "No 2D context in the engine worker" );
	return context;
};

export const blobPixelsOf = async ( blob: Blob ) => {
	const bitmap = await createImageBitmap( blob );
	const { width, height } = bitmap;
	const context = contextOf( new OffscreenCanvas( width, height ) );
	context.drawImage( bitmap, 0, 0 );
	bitmap.close();
	return context.getImageData( 0, 0, width, height );
};

export const pixelsOf = async ( dataUrl: string ) =>
	blobPixelsOf( await ( await fetch( dataUrl ) ).blob() );

export const shrinkImage = async ( dataUrl: string, width: number, quality: number ) => {
	const bitmap = await bitmapOf( dataUrl );
	const scale = Math.min( 1, width / bitmap.width );
	const canvas = new OffscreenCanvas(
		Math.round( bitmap.width * scale ),
		Math.round( bitmap.height * scale )
	);
	contextOf( canvas ).drawImage( bitmap, 0, 0, canvas.width, canvas.height );
	bitmap.close();
	const blob = await canvas.convertToBlob( { type: "image/jpeg", quality } );
	return dataUrlOf( blob.type, new Uint8Array( await blob.arrayBuffer() ) );
};
