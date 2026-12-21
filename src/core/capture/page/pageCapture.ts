import type { CapturedDocument, DocumentFrame, PageCaptureOptions } from "../../../shared/capture/pageCapture";
import { frameMarkerAttribute, maxAssetUrls } from "../../../shared/capture/pageCapture";
import { makeAttributesPortable } from "../../../tools/rip/portableHtml";
import type { PixelSource } from "../../color/pixels";
import type { FrameElement } from "../../frames/frames";
import { contentOffsetOf, frameTokenOf, isFrameElement } from "../../frames/frames";
import { isOwnHost, shadowRootOf } from "../../frames/shadowRoots";
import { isOwnSheet } from "../../styles/ownSheets";
import { rulesTextOf } from "../../styles/styleSheets";
import { stillsOf } from "../liveMedia";
import { copyFormState, resolveImage } from "../markup/markup";

export type DocumentCaptureOptions = {
	isOurs: ( element: Element ) => boolean;
	pixels: PixelSource | null;
	options: PageCaptureOptions;
};

type Pair = { original: Element; copy: Element };

type ShadowCopy = { root: ShadowRoot; content: DocumentFragment };

type Copied = { pairs: Pair[]; shadows: ShadowCopy[] };

const emptiedTags = new Set( [ "script", "noscript", "style", "link", "template" ] );
const droppedTags = new Set( [ "base" ] );
const droppedHttpEquiv = /^(content-security-policy|refresh)$/i;
const droppedAttributes = new Set( [ "nonce", "autofocus", "integrity", "loading" ] );
const scriptUrlAttributes = [
	"href",
	"src",
	"action",
	"formaction",
	"xlink:href",
	"data",
	"poster"
];
const scriptUrl = /^\s*javascript:/i;
const cssUrl = /url\(\s*(["']?)(https?:\/\/[^"')\s]+)\1\s*\)/g;
const httpUrl = /^https?:\/\//;
const definedPseudoClass = /:defined\b/g;
const closingStyleTag = /<\/(style)/gi;
const assetAttributes = [ "src", "poster", "background" ];
const imageLinkAttributes = [ "href", "xlink:href" ];
const imageLinkTags = [ "image", "feImage" ];

const isDropped = ( element: Element ) =>
	droppedTags.has( element.localName )
	|| ( element.localName === "meta"
		&& ( element.hasAttribute( "charset" )
			|| droppedHttpEquiv.test( element.getAttribute( "http-equiv" ) ?? "" ) ) );

const placeholderOf = ( element: Element, inert: Document ) => {
	const placeholder = inert.createElement( element.localName );
	if ( element.localName === "script" ) placeholder.setAttribute( "type", "text/plain" );
	return placeholder;
};

const copyTreeOf = ( root: Element, inert: Document, isOurs: ( element: Element ) => boolean ) => {
	const copied: Copied = { pairs: [], shadows: [] };
	const appendCopies = ( nodes: NodeListOf<ChildNode>, parent: Node ) => {
		for ( const node of nodes ) {
			const copy = copyOf( node );
			if ( copy ) parent.appendChild( copy );
		}
	};
	const copyOf = ( node: Node ): Node | null => {
		if ( node.nodeType === Node.TEXT_NODE || node.nodeType === Node.CDATA_SECTION_NODE ) {
			return inert.importNode( node, false );
		}
		if (
			!( node instanceof Element ) || isOurs( node ) || isOwnHost( node ) || isDropped( node )
		) {
			return null;
		}
		if ( emptiedTags.has( node.localName ) ) return placeholderOf( node, inert );
		const copy = inert.importNode( node, false ) as Element;
		copied.pairs.push( { original: node, copy } );
		const shadow = shadowRootOf( node );
		if ( shadow ) {
			const template = inert.createElement( "template" );
			template.setAttribute( "shadowrootmode", "open" );
			if ( template instanceof HTMLTemplateElement ) {
				copied.shadows.push( { root: shadow, content: template.content } );
				appendCopies( shadow.childNodes, template.content );
			}
			copy.appendChild( template );
		}
		appendCopies( node.childNodes, copy );
		return copy;
	};
	const copy = copyOf( root );
	return { copy: copy instanceof Element ? copy : inert.documentElement, ...copied };
};

const isScriptUrl = ( name: string, value: string ) =>
	scriptUrlAttributes.includes( name ) && scriptUrl.test( value );

const cleanAttributes = ( copy: Element, savesEdits: boolean ) => {
	for ( const { name, value } of [ ...copy.attributes ] ) {
		if ( name === "href" && isScriptUrl( name, value ) ) copy.setAttribute( name, "#" );
		else if (
			droppedAttributes.has( name )
			|| ( name.startsWith( "data-st-" ) && !savesEdits )
			|| isScriptUrl( name, value )
		) {
			copy.removeAttribute( name );
		}
	}
	makeAttributesPortable( copy );
};

const sourceSetUrls = ( sourceSet: string ) =>
	sourceSet.split( "," ).flatMap( ( candidate ) => candidate.trim().split( /\s+/ )[0] ?? [] );

const cssUrlsIn = ( css: string ) =>
	[ ...css.matchAll( cssUrl ) ].flatMap( ( match ) => match[2] ?? [] );

const assetAttributesOf = ( copy: Element ) =>
	imageLinkTags.includes( copy.localName )
		? [ ...assetAttributes, ...imageLinkAttributes ]
		: assetAttributes;

const assetUrlsOf = ( copy: Element ) => [
	...assetAttributesOf( copy )
		.map( ( name ) => copy.getAttribute( name ) ?? "" )
		.filter( ( url ) => httpUrl.test( url ) ),
	...sourceSetUrls( copy.getAttribute( "srcset" ) ?? "" ).filter( ( url ) =>
		httpUrl.test( url )
	),
	...cssUrlsIn( copy.getAttribute( "style" ) ?? "" )
];

const settleImage = ( original: HTMLImageElement, copy: Element ) => {
	if ( original.currentSrc ) {
		resolveImage( original, copy );
		return;
	}
	const lazySource = original.getAttribute( "data-src" );
	if ( lazySource && URL.canParse( lazySource, document.baseURI ) ) {
		copy.setAttribute( "src", new URL( lazySource, document.baseURI ).href );
	}
};

const freezeCanvas = ( original: HTMLCanvasElement, copy: Element, still: string | undefined ) => {
	if ( !( copy instanceof HTMLElement ) ) return;
	const { display, width, height } = getComputedStyle( original );
	copy.style.setProperty( "display", display === "inline" ? "inline-block" : display );
	copy.style.setProperty( "width", width );
	copy.style.setProperty( "height", height );
	if ( !still ) return;
	copy.style.setProperty( "background-image", `url("${still}")` );
	copy.style.setProperty( "background-size", "100% 100%" );
	copy.style.setProperty( "background-repeat", "no-repeat" );
};

const freezeMedia = (
	original: HTMLMediaElement,
	copy: Element,
	still: string | undefined,
	savesVideos: boolean
) => {
	if ( savesVideos && original instanceof HTMLVideoElement ) {
		copy.removeAttribute( "autoplay" );
		if ( still && !copy.hasAttribute( "poster" ) ) copy.setAttribute( "poster", still );
		return;
	}
	copy.removeAttribute( "src" );
	copy.removeAttribute( "autoplay" );
	copy.querySelectorAll( "source, track" ).forEach( ( child ) => child.remove() );
	if ( original instanceof HTMLVideoElement && still ) copy.setAttribute( "poster", still );
};

const frameOf = (
	original: FrameElement,
	copy: Element,
	marker: number,
	still: string | null
): DocumentFrame => {
	for ( const name of [ "src", "srcdoc", "allow", "name" ] ) copy.removeAttribute( name );
	copy.setAttribute( "sandbox", "" );
	copy.setAttribute( frameMarkerAttribute, String( marker ) );
	const offset = contentOffsetOf( original );
	return {
		marker,
		token: frameTokenOf( original ),
		box: {
			left: offset.x,
			top: offset.y,
			width: original.clientWidth,
			height: original.clientHeight
		},
		still
	};
};

const editSheetText = /data-st-(?:edit|force)|color-scheme\s*:/;

const styleElementsOf = async (
	root: Document | ShadowRoot,
	inert: Document,
	savesEdits: boolean
) => {
	const candidates = [ ...root.styleSheets, ...root.adoptedStyleSheets ].filter( ( sheet ) =>
		!sheet.disabled
	);
	const texts = await Promise.all( candidates.map( rulesTextOf ) );
	const unreadable: string[] = [];
	const styles = candidates.flatMap( ( sheet, index ) => {
		const text = texts[index];
		if ( isOwnSheet( sheet ) && ( !savesEdits || !editSheetText.test( text ?? "" ) ) ) {
			return [];
		}
		if ( text === null || text === undefined ) {
			unreadable.push( sheet.href ?? "inline style sheet" );
			return [];
		}
		const style = inert.createElement( "style" );
		if ( sheet.media.mediaText ) style.setAttribute( "media", sheet.media.mediaText );
		style.textContent = text
			.replace( definedPseudoClass, ":is(*)" )
			.replace( closingStyleTag, "<\\/$1" );
		return [ style ];
	} );
	return { styles, unreadable };
};

const doctypeOf = ( { doctype }: Document ) => {
	if ( !doctype ) return "";
	const publicId = doctype.publicId ? ` PUBLIC "${doctype.publicId}"` : "";
	const systemId = doctype.systemId
		? `${doctype.publicId ? "" : " SYSTEM"} "${doctype.systemId}"`
		: "";
	return `<!DOCTYPE ${doctype.name}${publicId}${systemId}>\n`;
};

const headOf = ( copy: Element, inert: Document ) => {
	const found = [ ...copy.children ].find( ( child ) => child.localName === "head" );
	if ( found ) return found;
	const head = inert.createElement( "head" );
	copy.prepend( head );
	return head;
};

const elementsWithin = ( root: ParentNode ): Element[] =>
	[ ...root.querySelectorAll( "*" ) ].flatMap( ( element ) =>
		element instanceof HTMLTemplateElement
			? [ element, ...elementsWithin( element.content ) ]
			: [ element ]
	);

const assetUrlsWithin = ( root: Element ) => [
	...new Set(
		[ root, ...elementsWithin( root ) ].flatMap( ( element ) =>
			element.localName === "style"
				? cssUrlsIn( element.textContent ?? "" )
				: assetUrlsOf( element )
		)
	)
];

export const captureDocument = async (
	{ isOurs, pixels, options }: DocumentCaptureOptions
): Promise<CapturedDocument> => {
	const stills = await stillsOf( document.documentElement, pixels );
	const inert = document.implementation.createHTMLDocument( "" );
	const { copy, pairs, shadows } = copyTreeOf( document.documentElement, inert, isOurs );
	const frames: DocumentFrame[] = [];
	for ( const { original, copy: element } of pairs ) {
		cleanAttributes( element, options.savesEdits );
		copyFormState( original, element, { savesText: options.savesText } );
		const still = stills.get( original );
		if ( original instanceof HTMLImageElement ) settleImage( original, element );
		else if ( original instanceof HTMLCanvasElement ) freezeCanvas( original, element, still );
		else if ( original instanceof HTMLMediaElement ) {
			freezeMedia( original, element, still, options.savesVideos );
		} else if ( isFrameElement( original ) ) {
			frames.push( frameOf( original, element, frames.length, still ?? null ) );
		}
	}
	const documentStyles = await styleElementsOf( document, inert, options.savesEdits );
	const head = headOf( copy, inert );
	head.append( ...documentStyles.styles );
	const unreadableSheets = [ ...documentStyles.unreadable ];
	for ( const { root, content } of shadows ) {
		const shadowStyles = await styleElementsOf( root, inert, options.savesEdits );
		content.prepend( ...shadowStyles.styles );
		unreadableSheets.push( ...shadowStyles.unreadable );
	}
	const charset = inert.createElement( "meta" );
	charset.setAttribute( "charset", "utf-8" );
	head.prepend( charset );
	if ( options.linksInNewTab ) {
		const linkTarget = inert.createElement( "base" );
		linkTarget.setAttribute( "target", "_blank" );
		head.prepend( linkTarget );
	}
	return {
		html: `${doctypeOf( document )}${copy.outerHTML}`,
		assetUrls: assetUrlsWithin( copy ).slice( 0, maxAssetUrls ),
		frames,
		unreadableSheets: [ ...new Set( unreadableSheets ) ]
	};
};
