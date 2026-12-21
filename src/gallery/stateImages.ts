import type { LoadedEntry } from "../library/model";
import type { ComponentCapture, ComponentState, StillTile } from "../shared/capture/components";
import { captureVersionOf, stillTileClasses, stillTileOf } from "../shared/capture/components";
import type { ZipEntry } from "../shared/zip";
import { textEntryOf, uniqueNamer } from "../shared/zip";
import { slugOf } from "./fileNames";

const xhtmlNamespace = "http://www.w3.org/1999/xhtml";
const svgNamespace = "http://www.w3.org/2000/svg";
const pixelRatio = 2;

export type ImageOptions = { optimized: boolean; withBackdrop: boolean };

export const svgOfMarkup = ( markup: string, width: number, height: number ) =>
	`<svg xmlns="${svgNamespace}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><foreignObject x="0" y="0" width="${width}" height="${height}">${markup}</foreignObject></svg>`;

const xhtmlOf = ( { css, html }: StillTile ) => {
	const parsed = new DOMParser().parseFromString( `<!doctype html><body>${html}`, "text/html" );
	const elementOf = ( tag: string, className?: string ) => {
		const element = parsed.createElementNS( xhtmlNamespace, tag );
		if ( className ) element.setAttribute( "class", className );
		return element;
	};
	const page = elementOf( "div", stillTileClasses.page );
	for ( const text of css ) {
		page.append( Object.assign( elementOf( "style" ), { textContent: text } ) );
	}
	const body = elementOf( "div", stillTileClasses.body );
	body.append( ...parsed.body.childNodes );
	page.append( body );
	return new XMLSerializer().serializeToString( page );
};

export const stateSvgOf = (
	capture: ComponentCapture,
	state: ComponentState,
	withBackdrop: boolean
) => {
	const tile = stillTileOf( capture, state, { withBackdrop } );
	return {
		svg: svgOfMarkup( xhtmlOf( tile ), tile.width, tile.height ),
		width: tile.width,
		height: tile.height
	};
};

const svgUrlOf = ( svg: string ) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent( svg )}`;

const decodedImageOf = async ( source: string ) => {
	const image = new Image();
	image.src = source;
	await image.decode();
	return image;
};

export const statePngOf = async ( svg: string, width: number, height: number ) => {
	const source = svgUrlOf( svg );
	await decodedImageOf( source );
	const image = await decodedImageOf( source );
	const canvas = new OffscreenCanvas( width * pixelRatio, height * pixelRatio );
	const context = canvas.getContext( "2d" );
	if ( !context ) throw new Error( "No 2D context" );
	context.scale( pixelRatio, pixelRatio );
	context.drawImage( image, 0, 0, width, height );
	return new Uint8Array(
		await ( await canvas.convertToBlob( { type: "image/png" } ) ).arrayBuffer()
	);
};

export const imageFilesOf = async (
	entries: LoadedEntry[],
	{ optimized, withBackdrop }: ImageOptions
): Promise<ZipEntry[]> => {
	const nameOf = uniqueNamer();
	const files: ZipEntry[] = [];
	for ( const { entry, content } of entries ) {
		if ( !content.component ) continue;
		const capture = captureVersionOf( content.component, optimized );
		const stem = nameOf( slugOf( entry.name ) );
		for ( const state of capture.statesWithStyles ) {
			const { svg, width, height } = stateSvgOf( capture, state, withBackdrop );
			files.push(
				textEntryOf( `${stem}-${state}.svg`, svg ),
				{ name: `${stem}-${state}.png`, data: await statePngOf( svg, width, height ) }
			);
		}
	}
	return files;
};
