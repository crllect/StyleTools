import type { ForcedFlag } from "../core/capture/states/forcedSelectors";
import { flagsOnAncestors, flagsOnElement, forceAttribute } from "../core/capture/states/forcedSelectors";
import { bytesOfDataUrl } from "../shared/dataUrl";
import type { SavedAsset, SavedAttribute, SavedChange, SavedElement, SavedFieldState, SavedNode, SavedRecording, SavedShadow, SavedSpan } from "../shared/motion/recording";
import { effectTimingOf, isSavedRecording, recordingFileName, urlReplacerOf } from "../shared/motion/recording";
import { readText } from "../shared/opfs";
import type { CanvasFrame } from "../tools/motion/recording/canvasFrames";
import type { Change, FieldElement, GhostSpan, RecordingData } from "../tools/motion/recording/recordingData";
import type { ReplayPins } from "../tools/motion/recording/recordingPlayer";
import { createPlayer } from "../tools/motion/recording/recordingPlayer";
import type { Sample } from "../tools/motion/recording/recordingTracks";
import { entryFolderOf } from "./files";
import type { LibraryEntry } from "./model";

type Rewrite = ( text: string ) => string;

type Scope = Document | ShadowRoot;

type Built = ReturnType<typeof rebuildDocument>;

const htmlNamespace = "http://www.w3.org/1999/xhtml";
const fallbackTag = "template";
const scriptlessMediaCss =
	"video:not([controls])::-webkit-media-controls { display: none !important; }";

const parsedRecording = ( text: string ) => {
	try {
		const parsed: unknown = JSON.parse( text );
		return isSavedRecording( parsed ) ? parsed : null;
	} catch {
		return null;
	}
};

export const readRecording = async ( entry: LibraryEntry ) => {
	const text = await readText( entryFolderOf( entry ), recordingFileName ).catch( () => null );
	return text ? parsedRecording( text ) : null;
};

const assetUrlsOf = ( assets: SavedAsset[] ) => {
	const urls = new Map<string, string>();
	for ( const { url, data } of assets ) {
		const decoded = bytesOfDataUrl( data );
		if ( decoded ) {
			urls.set(
				url,
				URL.createObjectURL( new Blob( [ decoded.bytes ], { type: decoded.type } ) )
			);
		}
	}
	return {
		rewrite: urlReplacerOf( urls ),
		release: () => urls.forEach( ( url ) => URL.revokeObjectURL( url ) )
	};
};

const isElement = ( node: Node | undefined ): node is Element =>
	node?.nodeType === Node.ELEMENT_NODE;

const parentAcrossShadows = ( element: Element ): Element | null => {
	if ( element.parentElement ) return element.parentElement;
	const root = element.getRootNode();
	return "host" in root ? ( root as ShadowRoot ).host : null;
};

const isStyleNode = ( node: Node | null ) => node?.nodeName.toLowerCase() === "style";

const createBuilder = ( doc: Document, rewrite: Rewrite ) => {
	const view = doc.defaultView;
	const nodes = new Map<number, Node>();
	const ids = new WeakMap<object, number>();
	const shadowRoots: ShadowRoot[] = [];
	const fields: { element: Element; field: SavedFieldState }[] = [];

	const remember = <Kept extends Node>( id: number, node: Kept ) => {
		nodes.set( id, node );
		ids.set( node, id );
		return node;
	};

	const setAttribute = ( element: Element, [ name, value, namespace ]: SavedAttribute ) => {
		try {
			if ( namespace === null ) element.setAttribute( name, rewrite( value ) );
			else element.setAttributeNS( namespace, name, rewrite( value ) );
		} catch {
			return;
		}
	};

	const adopt = ( scope: Scope, texts: string[] ) => {
		if ( !view ) return;
		scope.adoptedStyleSheets = texts.filter( ( text ) => text !== "" ).map( ( text ) => {
			const sheet = new view.CSSStyleSheet();
			sheet.replaceSync( rewrite( text ) );
			return sheet;
		} );
	};

	const createElement = ( { tag, namespace }: SavedElement ) => {
		try {
			return doc.createElementNS( namespace ?? htmlNamespace, tag );
		} catch {
			return doc.createElement( fallbackTag );
		}
	};

	const appendAll = ( parent: Node, children: SavedNode[], inStyle: boolean ) => {
		for ( const child of children ) parent.appendChild( build( child, inStyle ) );
	};

	const attachShadow = ( host: Element, saved: SavedShadow ) => {
		let root: ShadowRoot;
		try {
			root = host.attachShadow( { mode: "open" } );
		} catch {
			return;
		}
		remember( saved.id, root );
		shadowRoots.push( root );
		appendAll( root, saved.children, false );
		adopt( root, [ ...saved.adopted, saved.pins ] );
	};

	const buildElement = ( saved: SavedElement ) => {
		const element = remember( saved.id, createElement( saved ) );
		saved.attributes.forEach( ( attribute ) => setAttribute( element, attribute ) );
		appendAll( element, saved.children, saved.tag === "style" );
		if ( saved.content && "content" in element ) {
			appendAll( ( element as HTMLTemplateElement ).content, saved.content, false );
		}
		if ( saved.shadow ) attachShadow( element, saved.shadow );
		if ( saved.field ) fields.push( { element, field: saved.field } );
		return element;
	};

	const build = ( saved: SavedNode, inStyle: boolean ): Node => {
		if ( saved.kind === "text" ) {
			return remember(
				saved.id,
				doc.createTextNode( inStyle ? rewrite( saved.text ) : saved.text )
			);
		}
		if ( saved.kind === "comment" ) {
			return remember(
				saved.id,
				doc.createComment( saved.text )
			);
		}
		return buildElement( saved );
	};

	return { nodes, ids, shadowRoots, fields, remember, adopt, build };
};

const applyField = ( { element, field }: { element: Element; field: SavedFieldState } ) => {
	if ( field.kind === "checked" ) ( element as HTMLInputElement ).checked = field.on;
	else if ( field.kind === "selected" ) ( element as HTMLOptionElement ).selected = field.on;
	else ( element as HTMLInputElement ).value = field.value;
};

const rebuildDocument = ( doc: Document, saved: SavedRecording, rewrite: Rewrite ) => {
	const builder = createBuilder( doc, rewrite );
	const root = builder.build( saved.document.root, false );
	doc.replaceChild( root, doc.documentElement );
	builder.remember( saved.document.id, doc );
	builder.adopt( doc, [ ...saved.document.adopted, saved.document.pins, scriptlessMediaCss ] );
	saved.detached.forEach( ( tree ) => builder.build( tree, false ) );
	builder.fields.forEach( applyField );
	return { nodes: builder.nodes, ids: builder.ids, shadowRoots: builder.shadowRoots };
};

const createAttributeCheck = ( doc: Document ) => {
	const probe = doc.createElement( "i" );
	const known = new Map<string, boolean>();
	return ( name: string ) => {
		const cached = known.get( name );
		if ( cached !== undefined ) return cached;
		let isSettable = true;
		try {
			probe.setAttribute( name, "" );
		} catch {
			isSettable = false;
		}
		known.set( name, isSettable );
		return isSettable;
	};
};

const recordingDataOf = (
	saved: SavedRecording,
	built: Built,
	doc: Document,
	rewrite: Rewrite
) => {
	const nodeOf = ( id: number ) => built.nodes.get( id );
	const elementOf = ( id: number ) => {
		const node = nodeOf( id );
		return isElement( node ) ? node : null;
	};
	const elementsNamed = <Named extends Element>( names: string[] ) => ( id: number ) => {
		const element = elementOf( id );
		return element && names.includes( element.localName ) ? element as Named : null;
	};
	const isSettable = createAttributeCheck( doc );
	const nullableRewrite = ( text: string | null ) => ( text === null ? null : rewrite( text ) );

	const changeOf = ( change: SavedChange ): Change[] => {
		const target = nodeOf( change.target );
		if ( !target ) return [];
		if ( change.kind === "attribute" ) {
			return isElement( target ) && isSettable( change.name )
				? [ {
					...change,
					target,
					before: nullableRewrite( change.before ),
					after: nullableRewrite( change.after )
				} ]
				: [];
		}
		if ( change.kind === "text" ) {
			const css = (
				text: string
			) => ( isStyleNode( target.parentNode ) ? rewrite( text ) : text );
			return [ {
				...change,
				target: target as CharacterData,
				before: css( change.before ),
				after: css( change.after )
			} ];
		}
		const present = ( list: number[] ) => list.flatMap( ( id ) => nodeOf( id ) ?? [] );
		return [ {
			...change,
			target,
			added: present( change.added ),
			removed: present( change.removed ),
			next: change.next === null ? null : nodeOf( change.next ) ?? null
		} ];
	};

	const tracksOf = <Target>(
		tracks: { target: number; samples: Sample[] }[],
		targetOf: ( id: number ) => Target | null
	) => new Map( tracks.flatMap( ( { target, samples } ) => {
		const found = targetOf( target );
		return found ? [ [ found, samples ] as const ] : [];
	} ) );

	const ghostSpanOf = ( span: SavedSpan ): GhostSpan[] => {
		const target = elementOf( span.target );
		return target
			? [ {
				from: span.from,
				to: span.to,
				animation: null,
				target,
				pseudoElement: span.pseudoElement,
				keyframes: span.keyframes.map( ( keyframe ) =>
					Object.fromEntries(
						Object.entries( keyframe ).map( ( [ property, value ] ) => [
							property,
							typeof value === "string" ? rewrite( value ) : value
						] )
					) as Keyframe
				),
				timing: effectTimingOf( span.timing )
			} ]
			: [];
	};

	const canvasFramesOf = ( frames: { time: number; image: string }[] ): CanvasFrame[] =>
		frames.flatMap( ( { time, image } ) => {
			const decoded = bytesOfDataUrl( image );
			return decoded
				? [ { time, blob: new Blob( [ decoded.bytes ], { type: decoded.type } ) } ]
				: [];
		} );

	const data: RecordingData = {
		duration: saved.duration,
		changes: saved.changes.flatMap( changeOf ),
		animationTracks: new Map(
			saved.animations.map( ( { key, samples } ) => [ key, samples ] )
		),
		animationSources: new Map(),
		ghostSpans: new Map(
			saved.animations.map( ( { key, spans } ) => [ key, spans.flatMap( ghostSpanOf ) ] )
		),
		endRunning: new Map(),
		mediaTracks: tracksOf(
			saved.media,
			elementsNamed<HTMLMediaElement>( [ "video", "audio" ] )
		),
		svgTracks: tracksOf( saved.svgs, elementsNamed<SVGSVGElement>( [ "svg" ] ) ),
		windowScroll: saved.windowScroll,
		elementScroll: new Map(
			saved.elementScroll.flatMap( ( { target, samples } ) => {
				const element = elementOf( target );
				return element ? [ [ element, samples ] as const ] : [];
			} )
		),
		canvasFrames: new Map(
			saved.canvases.flatMap( ( { target, frames } ) => {
				const canvas = elementsNamed<HTMLCanvasElement>( [ "canvas" ] )( target );
				return canvas ? [ [ canvas, canvasFramesOf( frames ) ] as const ] : [];
			} )
		),
		images: saved.images.flatMap( ( { target, time } ) => {
			const image = elementsNamed<HTMLImageElement>( [ "img" ] )( target );
			return image ? [ { time, element: image } ] : [];
		} ),
		hover: saved.hover.map( ( { time, elements } ) => ( {
			time,
			elements: elements.flatMap( ( id ) => elementOf( id ) ?? [] )
		} ) ),
		focus: saved.focus.map( ( { time, element } ) => ( {
			time,
			element: element === null ? null : elementOf( element )
		} ) ),
		values: saved.values.flatMap( ( { time, element, value } ) => {
			const field = elementsNamed<FieldElement>( [ "input", "textarea", "select" ] )(
				element
			);
			return field ? [ { time, element: field, value } ] : [];
		} ),
		endValues: new Map(),
		markers: saved.markers
	};
	return data;
};

const offlinePins = (): ReplayPins => {
	let marked: Element[] = [];
	const clear = () => {
		marked.forEach( ( element ) => element.removeAttribute( forceAttribute ) );
		marked = [];
	};
	const show = ( hover: Element[], focus: Element | null ) => {
		const flags = new Map<Element, Set<ForcedFlag>>();
		const add = ( element: Element, added: ForcedFlag[] ) => {
			if ( added.length === 0 ) return;
			const set = flags.get( element ) ?? new Set<ForcedFlag>();
			added.forEach( ( flag ) => set.add( flag ) );
			flags.set( element, set );
		};
		const mark = ( element: Element, state: "hover" | "focus" ) => {
			add( element, flagsOnElement[state] );
			for (
				let ancestor = parentAcrossShadows( element );
				ancestor;
				ancestor = parentAcrossShadows( ancestor )
			) {
				add( ancestor, flagsOnAncestors[state] );
			}
		};
		clear();
		hover.forEach( ( element ) => mark( element, "hover" ) );
		if ( focus ) mark( focus, "focus" );
		for ( const [ element, set ] of flags ) {
			element.setAttribute( forceAttribute, [ ...set ].join( " " ) );
		}
		marked = [ ...flags.keys() ];
	};
	return { show, clear };
};

export const blankDocumentOf = ( saved: SavedRecording ) =>
	saved.quirks ? "<html></html>" : "<!doctype html><html></html>";

export const playSavedRecording = (
	frame: HTMLIFrameElement,
	saved: SavedRecording,
	onChange: () => void
) => {
	const doc = frame.contentDocument;
	const view = frame.contentWindow;
	if ( !doc || !view ) return null;
	const assets = assetUrlsOf( saved.assets );
	const built = rebuildDocument( doc, saved, assets.rewrite );
	const data = recordingDataOf( saved, built, doc, assets.rewrite );
	const unknownIds = new WeakMap<object, number>();
	let nextUnknownId = -1;
	const idOf = ( target: object ) => {
		const known = built.ids.get( target ) ?? unknownIds.get( target );
		if ( known !== undefined ) return known;
		const id = nextUnknownId--;
		unknownIds.set( target, id );
		return id;
	};
	const player = createPlayer( data, {
		animations: () =>
			[ doc, ...built.shadowRoots ].flatMap( ( scope: Scope ) => scope.getAnimations() ),
		idOf,
		pins: offlinePins(),
		scrollWindow: ( x, y ) => view.scrollTo( { left: x, top: y, behavior: "instant" } ),
		holdsMotion: true,
		drawsCanvases: false,
		ownMedia: () => undefined,
		onChange
	}, "start" );
	player.seek( 0 );
	return {
		player,
		release: () => {
			player.stop();
			assets.release();
		}
	};
};
