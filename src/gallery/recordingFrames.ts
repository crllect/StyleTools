import { blankDocumentOf, playSavedRecording } from "../library/savedRecording";
import type { ReplayState } from "../shared/motion/motion";
import type { SavedFrame, SavedRecording } from "../shared/motion/recording";
import type { NodeAccess } from "../tools/motion/recording/savedFrames";
import { followAction, pairedNodes } from "../tools/motion/recording/savedFrames";

type Played = NonNullable<ReturnType<typeof playSavedRecording>>;

export type FrameReplays = { follow: ( parent: ReplayState ) => void; release: () => void };

const replaySandbox = "allow-same-origin";
const replayedUrl = "about:srcdoc";
const beforeStartCss = "html { visibility: hidden !important; }";

const isElement = ( node: Node ): node is Element => node.nodeType === Node.ELEMENT_NODE;

const isIframe = ( node: Node ): node is HTMLIFrameElement =>
	isElement( node ) && node.localName === "iframe";

const domAccess: NodeAccess<Node> = {
	childrenOf: ( node ) => node.childNodes,
	shadowOf: ( node ) => ( isElement( node ) ? node.shadowRoot : null )
};

const iframesOf = ( doc: Document, saved: SavedRecording ) => {
	const root = doc.documentElement;
	const wanted = new Set( saved.frames.map( ( { target } ) => target ) );
	const iframes = new Map<number, HTMLIFrameElement>();
	if ( !root ) return iframes;
	for ( const [ id, node ] of pairedNodes( saved.document.root, root, wanted, domAccess ) ) {
		if ( isIframe( node ) ) iframes.set( id, node );
	}
	return iframes;
};

const beforeStartSheetIn = ( doc: Document ) => {
	const view = doc.defaultView;
	if ( !view ) return null;
	const sheet = new view.CSSStyleSheet();
	sheet.replaceSync( beforeStartCss );
	sheet.disabled = true;
	doc.adoptedStyleSheets = [ ...doc.adoptedStyleSheets, sheet ];
	return sheet;
};

const replayFrame = ( element: HTMLIFrameElement, frame: SavedFrame ): FrameReplays => {
	let played: Played | null = null;
	let nested: FrameReplays | null = null;
	let beforeStart: CSSStyleSheet | null = null;
	let latest: ReplayState | null = null;

	const followed = () => {
		if ( played ) nested?.follow( played.player.state() );
	};

	const follow = ( parent: ReplayState ) => {
		latest = parent;
		if ( !played ) return;
		const { seek, play, isBeforeStart } = followAction(
			parent,
			played.player.state(),
			frame.offset
		);
		if ( beforeStart ) beforeStart.disabled = !isBeforeStart;
		if ( seek !== null ) played.player.seek( seek );
		if ( play ) played.player.play( play.direction, play.speed );
	};

	const releasePlayed = () => {
		nested?.release();
		played?.release();
		nested = null;
		played = null;
		beforeStart = null;
	};

	const start = () => {
		releasePlayed();
		const doc = element.contentDocument;
		if ( doc?.URL !== replayedUrl ) return;
		played = playSavedRecording( element, frame.recording, followed );
		if ( !played ) return;
		beforeStart = beforeStartSheetIn( doc );
		nested = replayFrames( doc, frame.recording );
		if ( latest ) follow( latest );
		followed();
	};

	element.addEventListener( "load", start );
	element.removeAttribute( "loading" );
	element.setAttribute( "sandbox", replaySandbox );
	element.setAttribute( "srcdoc", blankDocumentOf( frame.recording ) );

	return {
		follow,
		release: () => {
			element.removeEventListener( "load", start );
			releasePlayed();
		}
	};
};

export const replayFrames = ( doc: Document, saved: SavedRecording ): FrameReplays => {
	const iframes = iframesOf( doc, saved );
	const replays = saved.frames.flatMap( ( frame ) => {
		const element = iframes.get( frame.target );
		return element ? [ replayFrame( element, frame ) ] : [];
	} );
	return {
		follow: ( parent ) => replays.forEach( ( replay ) => replay.follow( parent ) ),
		release: () => replays.forEach( ( replay ) => replay.release() )
	};
};
