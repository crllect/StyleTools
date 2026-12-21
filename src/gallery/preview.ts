import type { EntryContent, LibraryEntry, LoadedEntry } from "../library/model";
import { readEntry, readThumbnail } from "../library/store";
import { liveDocumentOf, livePadding, liveWidthOf } from "../shared/capture/components";
import { createElement } from "../ui/dom";
import { solidBackdropOf } from "./colors";

const previewPadding = 24;
const neutralizePagePosition =
	"body > * { position: relative !important; inset: auto !important; margin: 0 !important; "
	+ "float: none !important; }";

const componentDocument = ( { html, css }: EntryContent ) =>
	`<!doctype html><meta charset="utf-8"><style>html, body { margin: 0; height: 100%; } `
	+ `body { display: grid; place-items: center; padding: 12px; box-sizing: border-box; }</style>`
	+ `<style>${css}</style><style>${neutralizePagePosition}</style>${html}`;

export const sandboxedFrame = ( srcdoc: string ) => {
	const frame = createElement( "iframe", { sandbox: "", loading: "lazy", title: "Preview" } );
	frame.srcdoc = srcdoc;
	return frame;
};

const scaleToFit = (
	frame: HTMLIFrameElement,
	container: HTMLElement,
	{ entry, content }: LoadedEntry
) => {
	const { clientWidth, clientHeight } = container;
	if ( clientWidth === 0 ) return;
	const padding = content.component ? livePadding * 2 : previewPadding;
	const contentWidth = content.component
		? liveWidthOf( content.component )
		: entry.size.width + padding;
	const scale = Math.min(
		1,
		clientWidth / contentWidth,
		clientHeight / ( entry.size.height + padding )
	);
	frame.style.width = `${clientWidth / scale}px`;
	frame.style.height = `${clientHeight / scale}px`;
	frame.style.transform = `scale(${scale})`;
};

const stillOf = ( still: string | null ) =>
	still ? createElement( "img", { class: "previewStill", src: still, alt: "" } ) : "";

const showThumbnail = async ( container: HTMLElement, entry: LibraryEntry ) => {
	const file = await readThumbnail( entry );
	if ( !file ) return;
	const url = URL.createObjectURL( file );
	const image = createElement( "img", { class: "previewStill", src: url, alt: "" } );
	image.addEventListener( "load", () => URL.revokeObjectURL( url ), { once: true } );
	container.replaceChildren( image );
};

const fillPreview = ( container: HTMLElement, loaded: LoadedEntry ) => {
	const { content } = loaded;
	if ( content.page ) {
		void showThumbnail( container, loaded.entry );
		return;
	}
	if ( content.recording ) {
		container.replaceChildren( stillOf( content.recording.still ) );
		return;
	}
	if ( !content.html ) {
		container.replaceChildren( createElement( "pre", {}, content.css ) );
		return;
	}
	const place = ( srcdoc: string ) => {
		const frame = sandboxedFrame( srcdoc );
		container.replaceChildren( frame );
		new ResizeObserver( () => scaleToFit( frame, container, loaded ) ).observe( container );
	};
	const { component } = content;
	if ( component ) {
		void solidBackdropOf( component ).then( ( solidColor ) =>
			place( liveDocumentOf( component, { solidColor } ) )
		);
	} else {
		place( componentDocument( content ) );
	}
};

const previewContainer = () => createElement( "div", { class: "preview" } );

export const previewOf = ( loaded: LoadedEntry ) => {
	const container = previewContainer();
	fillPreview( container, loaded );
	return container;
};

export const lazyPreviewOf = ( entry: LibraryEntry ) => {
	const container = previewContainer();
	const observer = new IntersectionObserver( ( records ) => {
		if ( !records.some( ( record ) => record.isIntersecting ) ) return;
		observer.disconnect();
		void readEntry( entry ).then( ( content ) => {
			if ( content ) fillPreview( container, { entry, content } );
		} );
	} );
	observer.observe( container );
	return container;
};
