import type { CaptureParts } from "./core/capture/capture";
import { captureComponentWithParts, readable } from "./core/capture/capture";
import { createHandlerMark } from "./core/capture/interaction/handlerMark";
import type { InteractionRecording } from "./core/capture/interaction/interactionRecording";
import { startInteractionRecording } from "./core/capture/interaction/interactionRecording";
import type { InteractionBook } from "./core/capture/interaction/interactionScript";
import { createInteractionBook, interactionResultOf, withInteraction } from "./core/capture/interaction/interactionScript";
import { stillsOf } from "./core/capture/liveMedia";
import { recordWithCalls } from "./core/capture/motion/recordWithSources";
import { captureDocument } from "./core/capture/page/pageCapture";
import { installFrameDevtoolsApi } from "./core/frames/devtoolsApi";
import { isFrameElement } from "./core/frames/frames";
import { createFrameQueries } from "./core/frames/queries";
import { isOwnHost } from "./core/frames/shadowRoots";
import { customHtmlElement } from "./core/html";
import { isTypingElement } from "./core/input/pageInput";
import { createPageFreeze } from "./core/page/pageFreeze";
import { resolveDeepSelector } from "./core/selectors/selector";
import { createColorSchemeSwitch } from "./core/styles/colorScheme";
import { outlineCss, outlineStyleName } from "./core/styles/outlines";
import { createPageStyles } from "./core/styles/pageStyles";
import type { StatePins } from "./core/styles/statePins";
import { createStatePins } from "./core/styles/statePins";
import type { ComponentCapture } from "./shared/capture/components";
import { isPageCaptureOptions } from "./shared/capture/pageCapture";
import type { FrameState, KeyPhase } from "./shared/frames/frames";
import { frameAgentKey, idleFrameState, isForwardedKey } from "./shared/frames/frames";
import type { TracedCall } from "./shared/motion/motionSources";
import { onOrphaned } from "./shared/orphan";
import { loadPreferences } from "./shared/preferences";
import type { AnyFrameRequest } from "./shared/protocol";
import { sendRequest } from "./shared/protocol";
import type { Token } from "./shared/tokens/tokens";
import { createJsTime } from "./tools/motion/jsTime";
import { createMotionTarget } from "./tools/motion/motionTarget";
import { createPlayback } from "./tools/motion/playback";
import { createFrameReplica } from "./tools/motion/recording/frameRecording";
import { createPageCssSwitch } from "./tools/page/pageCss";
import { createSandbox } from "./tools/rip/sandbox";
import { frameSnapAt } from "./tools/ruler/snapping";

const walkingKeys = [ "Enter", "Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight" ];

type FrameInteraction = {
	capture: ComponentCapture;
	calls: TracedCall[];
	book: InteractionBook;
	stop: () => InteractionRecording;
	destroy: () => void;
};

let frameInteraction: FrameInteraction | null = null;
let lastCapturedFrameElement: Element | null = null;
const frameHandlerMark = createHandlerMark();

const finishFrameInteraction = () => {
	const current = frameInteraction;
	if ( !current ) return null;
	frameInteraction = null;
	try {
		const result = interactionResultOf( current.stop(), current.book );
		return {
			capture: withInteraction( current.capture, result ),
			calls: current.calls,
			stateCount: result.stateCount
		};
	} catch {
		return { capture: current.capture, calls: current.calls, stateCount: 0 };
	} finally {
		current.destroy();
	}
};

const startFrameInteraction = (
	capture: ComponentCapture,
	parts: CaptureParts,
	calls: TracedCall[],
	shadowRoot: ShadowRoot,
	host: HTMLElement
): FrameInteraction => {
	const sandbox = createSandbox( shadowRoot );
	const book = createInteractionBook( {
		...parts,
		stateRules: capture.unoptimized?.rules ?? capture.rules,
		sandbox,
		readable
	} );
	const recorder = startInteractionRecording( parts.root, {
		onNewElements: book.describe,
		onStep: () => {}
	} );
	return {
		capture,
		calls,
		book,
		stop: recorder.stop,
		destroy: () => {
			sandbox.destroy();
			host.remove();
		}
	};
};

const captureHere = async ( selector: string, tokens: Token[] ) => {
	if ( frameInteraction ) return finishFrameInteraction();
	const element = resolveDeepSelector( selector );
	if ( !element ) return null;
	const host = customHtmlElement( "style-tools" );
	host.style.cssText = "position: fixed; width: 0; height: 0; overflow: hidden;";
	const shadowRoot = host.attachShadow( { mode: "closed" } );
	document.documentElement.append( host );
	try {
		const { copiesJavaScript } = await loadPreferences();
		const { recording, calls } = copiesJavaScript
			? await recordWithCalls( element )
			: { recording: null, calls: [] };
		const live = recording?.root ?? element;
		const { capture, parts } = await captureComponentWithParts( live, {
			shadowRoot,
			tokens,
			recording,
			stills: await stillsOf( live, null )
		} );
		lastCapturedFrameElement = parts.root;
		if ( copiesJavaScript && parts.root.isConnected ) {
			frameInteraction = startFrameInteraction(
				capture,
				parts,
				calls,
				shadowRoot,
				host
			);
			return { capture: { ...capture, isRecordingInteraction: true }, calls };
		}
		host.remove();
		return { capture, calls };
	} catch ( error ) {
		host.remove();
		throw error;
	}
};

const createFollower = ( pins: StatePins ) => {
	const pageStyles = createPageStyles();
	const freeze = createPageFreeze( pins, false );
	const pageCss = createPageCssSwitch();
	const playback = createPlayback();
	const jsTime = createJsTime( idleFrameState.motion, false );
	const colorScheme = createColorSchemeSwitch();
	let state = idleFrameState;
	const replica = createFrameReplica( { playback, onChange: () => {} } );
	const motion = createMotionTarget( {
		playback,
		jsTime,
		isOurs: isOwnHost,
		isFrozen: () => state.frozen,
		isGhost: replica.isGhost
	} );

	const forwardKey = ( phase: KeyPhase ) => ( event: KeyboardEvent ) => {
		const { key, shiftKey } = event;
		if ( !event.isTrusted || !isForwardedKey( key ) ) return;
		if ( isTypingElement( event.composedPath()[0] ) ) return;
		if ( key !== "Alt" && ( event.altKey || event.ctrlKey || event.metaKey ) ) return;
		if ( walkingKeys.includes( key ) && state.mode !== "select" ) return;
		event.preventDefault();
		if ( key !== "Alt" ) event.stopImmediatePropagation();
		if ( event.repeat || ( phase === "up" && key !== "z" && key !== "Alt" ) ) return;
		void sendRequest( { type: "frameKey", key, phase, shiftKey } );
	};

	const onKeyDown = forwardKey( "down" );
	const onKeyUp = forwardKey( "up" );

	const askNewFrame = ( { target }: Event ) => {
		if ( target instanceof Element && isFrameElement( target ) ) {
			void sendRequest( { type: "injectNewFrames" } );
			window.styleToolsBootstrap?.askFrame( target );
		}
	};

	let listeners: AbortController | null = null;

	const listen = ( active: boolean ) => {
		listeners?.abort();
		listeners = active ? new AbortController() : null;
		if ( !listeners ) return;
		const options = { capture: true, signal: listeners.signal };
		window.addEventListener( "keydown", onKeyDown, options );
		window.addEventListener( "keyup", onKeyUp, options );
		document.addEventListener( "load", askNewFrame, options );
	};

	const applyMotion = ( { motion }: FrameState ) => {
		if ( motion.rate !== playback.getRate() ) playback.setRate( motion.rate );
		jsTime.setEnabled( motion.scripted );
		jsTime.setScaleDates( motion.scaleDates );
		if ( motion.scripted ) jsTime.setRate( motion.rate );
	};

	const apply = ( next: FrameState ) => {
		if ( next.active !== state.active ) listen( next.active );
		if ( !next.active && state.active ) {
			void pins.clear();
			motion.stop();
			replica.stop();
		}
		void freeze.set( next.frozen );
		if ( state.frozen && !next.frozen ) {
			motion.releaseHeld();
			motion.resetScrub();
		}
		if ( next.outlined ) pageStyles.setEverywhere( outlineStyleName, outlineCss );
		else pageStyles.remove( outlineStyleName );
		if ( next.cssDisabled ) pageCss.disable();
		else pageCss.enable();
		if ( JSON.stringify( next.motion ) !== JSON.stringify( state.motion ) ) applyMotion( next );
		colorScheme.set( next.colorScheme );
		replica.apply( next.recording );
		state = next;
	};

	return { apply, motion, replica };
};

const startAgent = () => {
	const pins = createStatePins();
	const follower = createFollower( pins );
	const queries = createFrameQueries( window.styleToolsBootstrap?.token ?? "", pins, follower );
	const removeDevtoolsApi = installFrameDevtoolsApi( queries );
	if ( window.styleToolsDevtools ) {
		window.styleToolsDevtools.markCaptured = () =>
			frameHandlerMark.mark( lastCapturedFrameElement );
		window.styleToolsDevtools.unmarkCaptured = frameHandlerMark.unmark;
	}
	chrome.runtime.onMessage.addListener( ( request: AnyFrameRequest, _sender, sendResponse ) => {
		if ( request.type === "frame:state" ) {
			if ( !request.state.active ) queries.stopWatching();
			follower.apply( request.state );
			return false;
		}
		if ( request.type === "frame:command" ) {
			queries.run( request.command );
			return false;
		}
		if ( request.token !== window.styleToolsBootstrap?.token ) return false;
		if ( request.type === "frame:query" ) {
			void queries.answer( request.query ).then( sendResponse, () => sendResponse( null ) );
			return true;
		}
		if ( request.type === "frame:snapTargets" ) {
			queries.watchScroll();
			sendResponse( frameSnapAt( request.points, request.extended ) );
			return false;
		}
		if ( request.type === "frame:capturePage" ) {
			if ( !isPageCaptureOptions( request.options ) ) {
				sendResponse( null );
				return false;
			}
			void captureDocument( {
				isOurs: isOwnHost,
				pixels: null,
				options: request.options
			} )
				.then( sendResponse, () => sendResponse( null ) );
			return true;
		}
		if ( request.type === "frame:recordingPart" ) {
			void follower.replica.exportPart( request.part ).then(
				sendResponse,
				() => sendResponse( null )
			);
			return true;
		}
		if ( request.type !== "frame:capture" ) return false;
		void queries
			.captureTokens()
			.then( ( tokens ) => captureHere( request.selector, tokens ) )
			.then( sendResponse, () => sendResponse( null ) );
		return true;
	} );
	void sendRequest( { type: "frameAgentReady" } ).then( ( state ) => {
		if ( state ) follower.apply( state );
	} );
	onOrphaned( () => {
		if ( frameInteraction ) {
			const current = frameInteraction;
			frameInteraction = null;
			current.destroy();
		}
		frameHandlerMark.unmark();
		follower.apply( idleFrameState );
		queries.run( { kind: "reset" } );
		removeDevtoolsApi();
	} );
};

if ( window !== window.top && !Reflect.has( window, frameAgentKey ) ) {
	Reflect.set( window, frameAgentKey, true );
	startAgent();
}
