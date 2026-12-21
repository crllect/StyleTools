import { withTimeout } from "../../../core/frames/frameClient";
import type { FrameElement } from "../../../core/frames/frames";
import { frameTokenOf, isFrameElement } from "../../../core/frames/frames";
import { shadowRootOf } from "../../../core/frames/shadowRoots";
import { absolutizeCssUrls } from "../../../core/styles/cssText";
import { isOwnSheet } from "../../../core/styles/ownSheets";
import { pinCssByScope } from "../../../core/styles/statePins";
import { importContextOf, rulesOf, walkStyleSheets, wrapInContext } from "../../../core/styles/styleSheets";
import { dataUrlOf } from "../../../shared/dataUrl";
import type { FrameLink, FrameRecordingPart, RecordingSnapshot, SavedAnimation, SavedAsset, SavedAttribute, SavedCanvas, SavedChange, SavedElement, SavedFieldState, SavedImage, SavedNode, SavedScroll, SavedShadow, SavedSpan, SavedTrack } from "../../../shared/motion/recording";
import { cssUrlsIn, isFrameRecordingSnapshot, isWebUrl, maxAssetUrls, savedTimingOf } from "../../../shared/motion/recording";
import { sendRequest } from "../../../shared/protocol";
import type { Change, FieldElement, GhostSpan, RecordingData } from "./recordingData";
import { isPasswordField, isTextField, replayHiddenAttribute, replayHiddenCss } from "./recordingData";
import type { Player } from "./recordingPlayer";
import type { Sample } from "./recordingTracks";
import type { RecordingSources } from "./savedFrames";

type Scope = Document | ShadowRoot;

const htmlNamespace = "http://www.w3.org/1999/xhtml";
const nodesPerChunk = 1500;
const assetBatch = 24;
const maxAssetCharacters = 40_000_000;
const frameExportMs = 30_000;
const keptOwnAttributes = new Set( [ "data-st-edit", replayHiddenAttribute ] );
const ownAttributePrefix = "data-st-";
const urlAttributes = new Set( [
	"src",
	"href",
	"poster",
	"action",
	"formaction",
	"background",
	"cite"
] );
const droppedAttributes = new Set( [ "srcdoc", "ping", "nonce", "integrity" ] );
const framedTags = new Set( [ "iframe", "frame" ] );
const inertTags = new Set( [
	"script",
	"noscript",
	"base",
	"object",
	"embed",
	"applet",
	"portal"
] );
const valueInputTypes = new Set( [
	"range",
	"number",
	"color",
	"date",
	"datetime-local",
	"month",
	"week",
	"time"
] );
const assetTags = new Set( [ "img", "image", "input" ] );
const scriptUrl = /^\s*javascript:/i;

const isStylesheetLink = ( element: Element ) =>
	element.localName === "link"
	&& ( element.getAttribute( "rel" ) ?? "" ).toLowerCase().split( /\s+/ ).includes(
		"stylesheet"
	);

const isInert = ( element: Element ) =>
	inertTags.has( element.localName )
	|| ( element.localName === "meta" && element.hasAttribute( "http-equiv" ) )
	|| ( element.localName === "link" && !isStylesheetLink( element ) )
	|| ( element.localName === "source" && element.parentElement?.localName === "picture" );

const absoluteUrl = ( url: string, baseUrl: string ) => {
	const trimmed = url.trim();
	if ( trimmed.startsWith( "#" ) || /^(data|blob|about):/i.test( trimmed ) ) return trimmed;
	return URL.canParse( trimmed, baseUrl ) ? new URL( trimmed, baseUrl ).href : trimmed;
};

const absoluteSrcset = ( srcset: string, baseUrl: string ) =>
	srcset
		.split( "," )
		.map( ( candidate ) => {
			const [ url = "", ...descriptors ] = candidate.trim().split( /\s+/ );
			return [ absoluteUrl( url, baseUrl ), ...descriptors ].join( " " );
		} )
		.join( ", " );

const pause = () => new Promise<void>( ( resolve ) => setTimeout( resolve, 0 ) );

const blobDataUrl = async ( blob: Blob ) =>
	dataUrlOf( blob.type, new Uint8Array( await blob.arrayBuffer() ) );

const imageDataUrl = ( image: HTMLImageElement ) => {
	if ( !image.complete || image.naturalWidth === 0 ) return null;
	const canvas = document.createElement( "canvas" );
	canvas.width = image.naturalWidth;
	canvas.height = image.naturalHeight;
	try {
		canvas.getContext( "2d" )?.drawImage( image, 0, 0 );
		return canvas.toDataURL();
	} catch {
		return null;
	}
};

const canvasStill = ( canvas: HTMLCanvasElement ) => {
	if ( canvas.width === 0 || canvas.height === 0 ) return null;
	try {
		return canvas.toDataURL( "image/webp", 0.9 );
	} catch {
		return null;
	}
};

const sheetOf = ( element: Element ) =>
	element instanceof HTMLStyleElement
		|| element instanceof HTMLLinkElement
		|| element instanceof SVGStyleElement
		? element.sheet
		: null;

const fieldStateOf = ( element: Element ): SavedFieldState | null => {
	if ( element instanceof HTMLInputElement ) {
		if ( element.type === "checkbox" || element.type === "radio" ) {
			return { kind: "checked", on: element.checked };
		}
		return valueInputTypes.has( element.type ) && element.value !== ""
			? { kind: "value", value: element.value }
			: null;
	}
	if ( element instanceof HTMLOptionElement ) return { kind: "selected", on: element.selected };
	return null;
};

const fetchedAssets = async ( urls: string[] ) => {
	const assets: SavedAsset[] = [];
	let characters = 0;
	for (
		let start = 0;
		start < urls.length && characters < maxAssetCharacters;
		start += assetBatch
	) {
		const fetched = await sendRequest( {
			type: "fetchAssets",
			urls: urls.slice( start, start + assetBatch )
		} ) ?? [];
		for ( const { url, data } of fetched ) {
			if ( characters + data.length > maxAssetCharacters ) continue;
			characters += data.length;
			assets.push( { url, data } );
		}
	}
	return assets;
};

const scopePinsOf = ( pinsCss: ReadonlyMap<Scope, string>, scope: Scope ) =>
	`${pinsCss.get( scope ) ?? ""}\n${replayHiddenCss}`;

const createSerializer = (
	isOurs: ( node: Node ) => boolean,
	pinsCss: ReadonlyMap<Scope, string>
) => {
	const baseUrl = document.baseURI;
	const ids = new Map<Node, number>();
	const inertIds = new Set<number>();
	const assetUrls = new Set<string>();
	const unreadableSheets: string[] = [];
	const canvases: HTMLCanvasElement[] = [];
	const framed: { id: number; frame: FrameElement }[] = [];
	const scrolled: SavedScroll[] = [];
	let nextId = 1;
	let sinceChunk = 0;

	const idOf = ( node: Node ) => {
		const known = ids.get( node );
		if ( known !== undefined ) return known;
		const id = nextId++;
		ids.set( node, id );
		return id;
	};

	const noteCss = ( css: string ) => {
		cssUrlsIn( css ).forEach( ( url ) => assetUrls.add( url ) );
		return css;
	};

	const noteAsset = ( url: string ) => {
		if ( isWebUrl( url ) ) assetUrls.add( url );
		return url;
	};

	const sheetText = async ( sheet: CSSStyleSheet ): Promise<string | null> => {
		const rules = await rulesOf( sheet );
		if ( !rules ) {
			unreadableSheets.push( sheet.href ?? "inline style sheet" );
			return null;
		}
		const sheetBase = sheet.href ?? baseUrl;
		const parts: string[] = [];
		for ( const rule of rules ) {
			if ( rule instanceof CSSImportRule ) {
				const imported = rule.styleSheet ? await sheetText( rule.styleSheet ) : null;
				if ( imported ) parts.push( wrapInContext( importContextOf( rule ), imported ) );
			} else {
				parts.push( absolutizeCssUrls( rule.cssText, sheetBase ) );
			}
		}
		return noteCss( parts.join( "\n" ) );
	};

	const adoptedOf = async ( scope: Scope ) => {
		const texts: string[] = [];
		for ( const sheet of scope.adoptedStyleSheets ) {
			if ( isOwnSheet( sheet ) ) continue;
			const text = await sheetText( sheet );
			if ( text !== null ) texts.push( text );
		}
		return texts;
	};

	const attributeValue = (
		element: Element,
		name: string,
		value: string | null
	): string | null | undefined => {
		const lowered = name.toLowerCase();
		if ( lowered.startsWith( "on" ) || droppedAttributes.has( lowered ) ) return undefined;
		if ( lowered.startsWith( ownAttributePrefix ) && !keptOwnAttributes.has( lowered ) ) {
			return undefined;
		}
		if ( framedTags.has( element.localName ) && lowered === "src" ) return undefined;
		if ( lowered === "value" && isPasswordField( element ) ) return undefined;
		if ( value === null ) return null;
		if ( lowered === "style" ) return noteCss( absolutizeCssUrls( value, baseUrl ) );
		if ( lowered === "srcset" ) return absoluteSrcset( value, baseUrl );
		if ( urlAttributes.has( lowered ) || lowered === "xlink:href" ) {
			if ( scriptUrl.test( value ) ) return undefined;
			const url = absoluteUrl( value, baseUrl );
			const isAsset = assetTags.has( element.localName ) || lowered === "poster";
			return isAsset ? noteAsset( url ) : url;
		}
		return value;
	};

	const attributesOf = ( element: Element ): SavedAttribute[] => {
		const attributes: SavedAttribute[] = [];
		for ( const attribute of element.attributes ) {
			const value = attributeValue( element, attribute.name, attribute.value );
			if ( typeof value === "string" ) {
				attributes.push( [ attribute.name, value, attribute.namespaceURI ] );
			}
		}
		if ( element instanceof HTMLImageElement && element.currentSrc ) {
			const source = element.currentSrc.startsWith( "blob:" )
				? imageDataUrl( element ) ?? element.currentSrc
				: noteAsset( element.currentSrc );
			return [
				...attributes.filter( ( [ name ] ) =>
					![ "src", "srcset", "sizes" ].includes( name )
				),
				[ "src", source, null ]
			];
		}
		return attributes;
	};

	const chunk = async () => {
		if ( ++sinceChunk < nodesPerChunk ) return;
		sinceChunk = 0;
		await pause();
	};

	const inertElement = ( element: Element ): SavedElement => {
		const id = idOf( element );
		inertIds.add( id );
		return {
			kind: "element",
			id,
			tag: "template",
			namespace: null,
			attributes: [],
			children: [],
			content: null,
			shadow: null,
			field: null
		};
	};

	const textNode = ( node: Text, css: string | null ): SavedNode => ( {
		kind: "text",
		id: idOf( node ),
		text: css ?? node.data
	} );

	const styleText = ( element: Element, sheet: CSSStyleSheet | null ) =>
		sheet
			? sheetText( sheet )
			: Promise.resolve( noteCss( absolutizeCssUrls( element.textContent ?? "", baseUrl ) ) );

	const styleChildren = ( element: Element, text: string ): SavedNode[] => {
		const onlyText = element.childNodes.length === 1 && element.firstChild instanceof Text
			? element.firstChild
			: null;
		return [ { kind: "text", id: onlyText ? idOf( onlyText ) : nextId++, text } ];
	};

	const linkElement = ( element: Element ): SavedElement => ( {
		kind: "element",
		id: idOf( element ),
		tag: "link",
		namespace: null,
		attributes: attributesOf( element ),
		children: [],
		content: null,
		shadow: null,
		field: null
	} );

	const childrenOf = async ( nodes: NodeListOf<ChildNode> ) => {
		const saved: SavedNode[] = [];
		for ( const node of nodes ) {
			const child = await serializeNode( node );
			if ( child ) saved.push( child );
		}
		return saved;
	};

	const serializeShadow = async ( root: ShadowRoot ): Promise<SavedShadow> => ( {
		id: idOf( root ),
		children: await childrenOf( root.childNodes ),
		adopted: await adoptedOf( root ),
		pins: scopePinsOf( pinsCss, root )
	} );

	const noteScroll = ( element: Element ) => {
		if ( element === document.documentElement || element === document.body ) return;
		if ( element.scrollTop === 0 && element.scrollLeft === 0 ) return;
		scrolled.push( {
			target: idOf( element ),
			samples: [ { time: 0, x: element.scrollLeft, y: element.scrollTop } ]
		} );
	};

	const serializeElement = async ( element: Element ): Promise<SavedElement> => {
		if ( isInert( element ) ) return inertElement( element );
		const id = idOf( element );
		const isLink = isStylesheetLink( element );
		const isStyle = element.localName === "style" || isLink;
		const sheet = sheetOf( element );
		const css = isStyle ? await styleText( element, sheet ) : null;
		if ( isLink && css === null ) return linkElement( element );
		if ( element instanceof HTMLCanvasElement ) canvases.push( element );
		if ( isFrameElement( element ) && element.isConnected ) {
			framed.push( { id, frame: element } );
		}
		if ( element.isConnected ) noteScroll( element );
		const root = shadowRootOf( element );
		return {
			kind: "element",
			id,
			tag: isStyle ? "style" : element.localName,
			namespace: element.namespaceURI === htmlNamespace ? null : element.namespaceURI,
			attributes: isLink
				? attributesOf( element ).filter( ( [ name ] ) => name === "media" )
				: attributesOf( element ),
			children: css === null
				? await childrenOf( element.childNodes )
				: styleChildren( element, css ),
			content: element instanceof HTMLTemplateElement
				? await childrenOf( element.content.childNodes )
				: null,
			shadow: root ? await serializeShadow( root ) : null,
			field: fieldStateOf( element )
		};
	};

	const serializeNode = async ( node: Node ): Promise<SavedNode | null> => {
		await chunk();
		if ( isOurs( node ) ) return null;
		if ( node instanceof Element ) return serializeElement( node );
		if ( node instanceof Text ) return textNode( node, null );
		if ( node instanceof Comment ) {
			return {
				kind: "comment",
				id: idOf( node ),
				text: node.data
			};
		}
		return null;
	};

	const rootOf = ( node: Node ) => {
		let root = node;
		while ( root.parentNode ) root = root.parentNode;
		return root;
	};

	const detachedTrees = async ( changes: Change[] ) => {
		const trees: SavedNode[] = [];
		for ( const change of changes ) {
			if ( change.kind !== "children" ) continue;
			for ( const node of change.added ) {
				if ( ids.has( node ) ) continue;
				const root = rootOf( node );
				if ( ids.has( root ) || root instanceof Document || root instanceof ShadowRoot ) {
					continue;
				}
				const tree = await serializeNode( root );
				if ( tree ) trees.push( tree );
			}
		}
		return trees;
	};

	const usableId = ( node: Node | null ) => {
		const id = node ? ids.get( node ) : undefined;
		return id === undefined || inertIds.has( id ) ? null : id;
	};

	const parentIsStyle = ( node: Node ) => node.parentNode?.nodeName.toLowerCase() === "style";

	const savedChangeOf = ( change: Change ): SavedChange | null => {
		const target = usableId( change.target );
		if ( target === null ) return null;
		if ( change.kind === "attribute" ) {
			const before = attributeValue( change.target, change.name, change.before );
			const after = attributeValue( change.target, change.name, change.after );
			if ( before === undefined || after === undefined ) return null;
			return {
				kind: "attribute",
				time: change.time,
				target,
				name: change.name,
				namespace: change.namespace,
				before,
				after
			};
		}
		if ( change.kind === "text" ) {
			const css = ( text: string ) =>
				parentIsStyle( change.target ) ? absolutizeCssUrls( text, baseUrl ) : text;
			return {
				kind: "text",
				time: change.time,
				target,
				before: css( change.before ),
				after: css( change.after )
			};
		}
		const present = ( nodes: Node[] ) =>
			nodes.flatMap( ( node ) => {
				const id = ids.get( node );
				return id === undefined ? [] : [ id ];
			} );
		const added = present( change.added );
		const removed = present( change.removed );
		if ( added.length === 0 && removed.length === 0 ) return null;
		return {
			kind: "children",
			time: change.time,
			target,
			added,
			removed,
			next: change.next ? ids.get( change.next ) ?? null : null
		};
	};

	return {
		ids,
		idOf,
		assetUrls,
		unreadableSheets,
		canvases,
		framed,
		scrolled,
		adoptedOf,
		serializeElement,
		detachedTrees,
		savedChangeOf,
		usableId,
		noteCss
	};
};

type Serializer = ReturnType<typeof createSerializer>;

const tracksOf = <Target extends Node>(
	tracks: Map<Target, Sample[]>,
	serializer: Serializer
): SavedTrack[] =>
	[ ...tracks ].flatMap( ( [ target, samples ] ) => {
		const id = serializer.usableId( target );
		return id === null ? [] : [ { target: id, samples } ];
	} );

const savedKeysOf = ( data: RecordingData, serializer: Serializer ) => {
	const keys = new Map<string, string>();
	let scripts = 0;
	for ( const [ key, source ] of data.animationSources ) {
		if ( source.kind === "script" ) {
			keys.set( key, `script:${++scripts}` );
			continue;
		}
		const owner = source.owner ? serializer.usableId( source.owner ) : 0;
		if ( owner === null ) continue;
		keys.set(
			key,
			`${source.kind}:${
				source.owner ? `${owner}${source.pseudoElement ?? ""}` : "0"
			}:${source.name}`
		);
	}
	return keys;
};

const savedKeyframesOf = ( keyframes: Keyframe[], baseUrl: string, serializer: Serializer ) =>
	keyframes.map( ( keyframe ) =>
		Object.fromEntries(
			Object.entries( keyframe ).map( ( [ property, value ] ) => [
				property,
				typeof value === "string"
					? serializer.noteCss( absolutizeCssUrls( value, baseUrl ) )
					: value
			] )
		) as Keyframe
	);

const savedSpansOf = ( spans: GhostSpan[], serializer: Serializer ) =>
	spans.flatMap( ( span ): SavedSpan[] => {
		const target = serializer.usableId( span.target );
		return target === null ? [] : [ {
			from: span.from,
			to: span.to,
			target,
			pseudoElement: span.pseudoElement,
			keyframes: savedKeyframesOf( span.keyframes, document.baseURI, serializer ),
			timing: savedTimingOf( span.timing )
		} ];
	} );

const animationsOf = ( data: RecordingData, serializer: Serializer ): SavedAnimation[] => {
	const keys = savedKeysOf( data, serializer );
	return [ ...keys ].map( ( [ key, savedKey ] ) => ( {
		key: savedKey,
		samples: data.animationTracks.get( key ) ?? [],
		spans: savedSpansOf( data.ghostSpans.get( key ) ?? [], serializer )
	} ) );
};

const canvasesOf = async ( data: RecordingData, serializer: Serializer ) => {
	const saved: SavedCanvas[] = [];
	for ( const [ canvas, frames ] of data.canvasFrames ) {
		const target = serializer.usableId( canvas );
		if ( target === null || frames.length === 0 ) continue;
		saved.push( {
			target,
			frames: await Promise.all(
				frames.map( async ( { time, blob } ) => ( {
					time,
					image: await blobDataUrl( blob )
				} ) )
			)
		} );
	}
	for ( const canvas of serializer.canvases ) {
		const target = serializer.usableId( canvas );
		const still = data.canvasFrames.has( canvas ) ? null : canvasStill( canvas );
		if ( target !== null && still ) {
			saved.push( { target, frames: [ { time: 0, image: still } ] } );
		}
	}
	return saved;
};

const elementScrollOf = ( data: RecordingData, serializer: Serializer ): SavedScroll[] => {
	const recorded = [ ...data.elementScroll ].flatMap( ( [ element, samples ] ) => {
		const target = serializer.usableId( element );
		return target === null ? [] : [ { target, samples } ];
	} );
	const recordedTargets = new Set( recorded.map( ( { target } ) => target ) );
	return [
		...recorded,
		...serializer.scrolled.filter( ( { target } ) => !recordedTargets.has( target ) )
	];
};

const imagesOf = ( data: RecordingData, serializer: Serializer ): SavedImage[] =>
	data.images.flatMap( ( { time, element } ) => {
		const target = serializer.usableId( element );
		return target === null ? [] : [ { target, time } ];
	} );

const startValueOf = ( element: FieldElement, value: string ) =>
	element instanceof HTMLSelectElement ? value : element.defaultValue;

const valuesOf = ( data: RecordingData, serializer: Serializer ) =>
	data.values.flatMap( ( { time, element, value } ) => {
		const id = serializer.usableId( element );
		if ( id === null || isPasswordField( element ) ) return [];
		const shown = time === 0 && isTextField( element ) ? startValueOf( element, value ) : value;
		return [ { time, element: id, value: shown } ];
	} );

const frameLinksOf = ( serializer: Serializer ) =>
	serializer.framed.flatMap( ( { id, frame } ): FrameLink[] => {
		const token = frameTokenOf( frame );
		return token ? [ { target: id, token } ] : [];
	} );

const snapshotAtStart = async (
	data: RecordingData,
	isOurs: ( node: Node ) => boolean
): Promise<RecordingSnapshot> => {
	const pinsCss = pinCssByScope( ( await walkStyleSheets() ).rules );
	const serializer = createSerializer( isOurs, pinsCss );
	const documentId = serializer.idOf( document );
	const root = await serializer.serializeElement( document.documentElement );
	const adopted = await serializer.adoptedOf( document );
	const detached = await serializer.detachedTrees( data.changes );
	const changes = data.changes.flatMap( ( change ) => {
		const saved = serializer.savedChangeOf( change );
		return saved ? [ saved ] : [];
	} );
	const animations = animationsOf( data, serializer );
	const canvases = await canvasesOf( data, serializer );
	const recording = {
		duration: data.duration,
		viewport: { width: window.innerWidth, height: window.innerHeight },
		quirks: document.compatMode === "BackCompat",
		document: { id: documentId, root, adopted, pins: scopePinsOf( pinsCss, document ) },
		detached,
		changes,
		animations,
		media: tracksOf( data.mediaTracks, serializer ),
		svgs: tracksOf( data.svgTracks, serializer ),
		windowScroll: data.windowScroll,
		elementScroll: elementScrollOf( data, serializer ),
		canvases,
		images: imagesOf( data, serializer ),
		hover: data.hover.map( ( { time, elements } ) => ( {
			time,
			elements: elements.flatMap( ( element ) => serializer.usableId( element ) ?? [] )
		} ) ),
		focus: data.focus.map( ( { time, element } ) => ( {
			time,
			element: element ? serializer.usableId( element ) : null
		} ) ),
		values: valuesOf( data, serializer ),
		markers: data.markers,
		assets: [],
		unreadableSheets: serializer.unreadableSheets,
		frames: []
	};
	return {
		recording,
		links: frameLinksOf( serializer ),
		assetUrls: [ ...serializer.assetUrls ].slice( 0, maxAssetUrls )
	};
};

export const exportRecording = async (
	data: RecordingData,
	player: Player,
	isOurs: ( node: Node ) => boolean
): Promise<RecordingSnapshot> => {
	const position = player.position();
	player.play( 0, player.state().speed );
	player.seek( 0 );
	player.restoreCanvases();
	player.restoreImages();
	try {
		return await snapshotAtStart( data, isOurs );
	} finally {
		player.seek( position );
	}
};

const framePartOf = ( token: string, part: number ): Promise<FrameRecordingPart | null> =>
	sendRequest( { type: "frameRecordingPart", token, part } );

const frameTextOf = async ( token: string ) => {
	const first = await withTimeout( framePartOf( token, 0 ), frameExportMs );
	if ( !first ) return null;
	const texts = [ first.text ];
	for ( let part = 1; part < first.parts; part++ ) {
		const next = await framePartOf( token, part );
		if ( !next ) return null;
		texts.push( next.text );
	}
	return texts.join( "" );
};

const parsedSnapshot = ( text: string ) => {
	try {
		const parsed: unknown = JSON.parse( text );
		return isFrameRecordingSnapshot( parsed ) ? parsed : null;
	} catch {
		return null;
	}
};

const askFrameRecording = async ( token: string ) => {
	const text = await frameTextOf( token );
	return text === null ? null : parsedSnapshot( text );
};

export const topRecordingSources: RecordingSources = {
	askFrame: askFrameRecording,
	fetchAssets: fetchedAssets
};
