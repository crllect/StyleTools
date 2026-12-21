import { hasSiteAccess, injectIntoOpenTab, injectMainWorldHooksInto, injectNewFramesOnce, setPrematureInjection, setShadowRootOpening, syncRegistrations } from "./background/access";
import { expectTopFrame, injectAndAwaitTopFrame, runExclusive, showLayer, topFrameHandled, whenTopFrameHandled } from "./background/activation";
import { acceptDevtoolsSession, forgetStartedFromDevtools, isDevtoolsSessionLive, wasStartedFromDevtools } from "./background/devtoolsSessions";
import { describeColors } from "./background/engine/colorEngine";
import { acceptEngineHost } from "./background/engine/engineHosts";
import { capturePixels, findPixelEdges, forgetPixels } from "./background/engine/pixels";
import { forgetProfile, startProfile, stopProfile } from "./background/engine/profiler";
import { captureInFrame, commandFrames, expectElementsPick, forgetFrameState, forwardElementsPick, forwardFrameBoxes, forwardKeyToTop, frameUrlOfToken, frameUrls, hitTestInFrames, joinFrame, queryFrame, readFrameState, recordingPartInFrame, setFrameState, snapTargetsInFrame } from "./background/frames";
import { expectGrant, reloadGrantedTabs } from "./background/grantReloads";
import { startMotionTrace, stopMotionTrace } from "./background/motionTrace";
import { peekRuntime, queryRuntime } from "./background/runtime";
import { isExtensionPage, isOwnSender } from "./background/senders";
import { fetchAssets, fetchSource } from "./background/storage/assets";
import { captureFrameDocument, savePage } from "./background/storage/pageSaves";
import { claimState, forgetState, persistState, resumeAfterNavigation, resumeFromBootstrap } from "./background/storage/persistence";
import { resetSite, runCookies, runSiteData } from "./background/storage/siteData";
import { acceptPanelPort, announceStatus, forgetTabState, setCapturedComponent, setLayerActive, setLayerError, setLayerState, setSelection, sweepCapturedFiles, watchedTabIds } from "./background/tabs";
import { installShadowRootOpening, installTimeScale } from "./background/timeScale";
import { listenToUserScripts, runUserScripts, syncUserScripts } from "./background/userScripts";
import { sweepExpired } from "./library/archive";
import { isPageCapture, isPageCaptureOptions } from "./shared/capture/pageCapture";
import { enginePortName } from "./shared/engineJobs";
import { isFrameCommand, isFrameQuery } from "./shared/frames/frameQueries";
import { isForwardedKey, isFrameBoxUpdate, isFrameState, isSnapPoints, keyPhases } from "./shared/frames/frames";
import { isLayerState } from "./shared/layer";
import { devtoolsSessionPortName, readPrematureInjection } from "./shared/prematureInjection";
import { isNodeRef } from "./shared/properties";
import type { AnyRequest, RequestOf, RequestType, ResponseOf, RuntimeCommand } from "./shared/protocol";
import { panelPortName } from "./shared/protocol";
import { isCookieOperation, isSiteDataOperation } from "./shared/siteData";
import { isUserScriptOperation } from "./shared/userScripts";
import { isFiniteNumber, isOneOf, isShortText } from "./shared/validate";

type Sender = chrome.runtime.MessageSender;

type Handler<Type extends RequestType> = (
	request: RequestOf<Type>,
	sender: Sender
) => Promise<ResponseOf<Type>> | ResponseOf<Type>;

type SenderPolicy = "extensionPage" | "topFrame" | "childFrame" | "anyFrame" | "topFrameOrPage";

const galleryPage = "gallery/gallery.html";
const maxCaptureLength = 4_000_000;
const archiveSweepAlarm = "sweepArchive";

const tabIdOf = ( sender: Sender ) => {
	const tabId = sender.tab?.id;
	if ( tabId === undefined ) throw new Error( "This request must come from a tab" );
	return tabId;
};

const frameIdOf = ( sender: Sender ) => sender.frameId ?? -1;

const isFrameOfTab = ( sender: Sender ) =>
	isOwnSender( sender ) && sender.tab?.id !== undefined && frameIdOf( sender ) >= 0;

const allows: Record<SenderPolicy, ( sender: Sender ) => boolean> = {
	extensionPage: isExtensionPage,
	topFrame: ( sender ) => isFrameOfTab( sender ) && frameIdOf( sender ) === 0,
	childFrame: ( sender ) => isFrameOfTab( sender ) && frameIdOf( sender ) > 0,
	anyFrame: isFrameOfTab,
	topFrameOrPage: ( sender ) =>
		isExtensionPage( sender ) || ( isFrameOfTab( sender ) && frameIdOf( sender ) === 0 )
};

const senderPolicies: Record<RequestType, SenderPolicy> = {
	describeColors: "topFrame",
	savePage: "topFrame",
	capturePage: "extensionPage",
	frameCapturePage: "topFrame",
	frameRecordingPart: "topFrame",
	openLibrary: "topFrameOrPage",
	installTimeScale: "anyFrame",
	setShadowRootOpening: "topFrame",
	persistState: "topFrame",
	forgetState: "topFrame",
	claimState: "topFrame",
	topFrameLoaded: "topFrame",
	frameHitTest: "topFrame",
	layerChanged: "topFrame",
	layerFailed: "topFrame",
	selectionChanged: "topFrame",
	frameQuery: "topFrame",
	frameCommand: "topFrame",
	frameElementPicked: "childFrame",
	expectElementsPick: "extensionPage",
	frameUrls: "extensionPage",
	frameUrl: "extensionPage",
	setRootVariable: "extensionPage",
	frameCapture: "topFrame",
	frameSnapTargets: "topFrame",
	frameBoxes: "childFrame",
	frameJoin: "childFrame",
	frameAgentReady: "childFrame",
	frameStateChanged: "topFrame",
	frameKey: "childFrame",
	setPrematureInjection: "extensionPage",
	expectGrant: "extensionPage",
	devtoolsNavigated: "extensionPage",
	devtoolsMayEvaluate: "extensionPage",
	injectNewFrames: "anyFrame",
	scanTokens: "extensionPage",
	scanColors: "extensionPage",
	showTokenUsage: "extensionPage",
	componentCaptured: "topFrame",
	fetchAssets: "topFrame",
	fetchSource: "anyFrame",
	treeChildren: "extensionPage",
	motionTrace: "anyFrame",
	capturePixels: "topFrame",
	pixelEdges: "topFrame",
	motionSnapshot: "extensionPage",
	layerStateChanged: "topFrame",
	toolState: "extensionPage",
	captureScreen: "extensionPage",
	siteData: "extensionPage",
	cookies: "extensionPage",
	resetSite: "extensionPage",
	userScripts: "extensionPage",
	profileStart: "extensionPage",
	profileStop: "extensionPage",
	sweepArchive: "extensionPage",
	showLayer: "extensionPage",
	recordingPart: "extensionPage",
	changes: "extensionPage"
};

const rejected = ( reason: string ) => {
	throw new Error( reason );
};

const mayEvaluateIn = async ( tabId: number ) =>
	await readPrematureInjection() || await wasStartedFromDevtools( tabId );

const handlers: { [Type in RequestType]: Handler<Type> } = {
	describeColors: ( { colors } ) => describeColors( colors ),
	savePage: ( { page, label, attachesProfile } ) =>
		isPageCapture( page ) && typeof label === "string"
			? savePage( page, label, attachesProfile === true )
			: rejected( "Malformed page" ),
	capturePage: ( { tabId, label, attachesProfile, options } ) =>
		isFiniteNumber( tabId ) && isShortText( label ) && isPageCaptureOptions( options )
			? queryRuntime( tabId, {
				type: "runtime:capturePage",
				label,
				attachesProfile: attachesProfile === true,
				options
			} )
			: rejected( "Malformed page capture" ),
	frameCapturePage: ( { token, options }, sender ) =>
		isShortText( token ) && isPageCaptureOptions( options )
			? captureFrameDocument( tabIdOf( sender ), token, options )
			: rejected( "Malformed page capture" ),
	frameRecordingPart: ( { token, part }, sender ) =>
		isShortText( token ) && Number.isSafeInteger( part ) && part >= 0
			? recordingPartInFrame( tabIdOf( sender ), token, part )
			: rejected( "Malformed recording part" ),
	openLibrary: async () =>
		Boolean( await chrome.tabs.create( { url: chrome.runtime.getURL( galleryPage ) } ) ),
	installTimeScale: ( _request, sender ) =>
		installTimeScale( tabIdOf( sender ), frameIdOf( sender ) ),
	setShadowRootOpening: async ( { enabled }, sender ) => {
		if ( enabled ) await installShadowRootOpening( tabIdOf( sender ) );
		return setShadowRootOpening( enabled );
	},
	persistState: async ( { toolStates, documentStartTime }, sender ) => {
		const saved = await persistState( tabIdOf( sender ), toolStates, documentStartTime );
		void announceStatus( tabIdOf( sender ) );
		return saved;
	},
	forgetState: async ( _request, sender ) => {
		const forgotten = await forgetState( tabIdOf( sender ) );
		void announceStatus( tabIdOf( sender ) );
		return forgotten;
	},
	claimState: ( { documentStartTime }, sender ) =>
		claimState( tabIdOf( sender ), documentStartTime ),
	topFrameLoaded: async ( { documentStartTime }, sender ) => {
		const tabId = tabIdOf( sender );
		void expectTopFrame( tabId );
		try {
			await setLayerActive( tabId, false );
			await forgetFrameState( tabId );
			return await resumeFromBootstrap( tabId, documentStartTime );
		} finally {
			topFrameHandled( tabId );
		}
	},
	frameHitTest: ( { token, x, y }, sender ) =>
		isShortText( token ) && isFiniteNumber( x ) && isFiniteNumber( y )
			? hitTestInFrames( tabIdOf( sender ), { token, x, y } )
			: rejected( "Malformed hit test" ),
	frameQuery: ( { token, query }, sender ) =>
		isShortText( token ) && isFrameQuery( query )
			? queryFrame( tabIdOf( sender ), token, query )
			: rejected( "Malformed frame query" ),
	frameCommand: ( { command }, sender ) =>
		isFrameCommand( command )
			? commandFrames( tabIdOf( sender ), command )
			: rejected( "Malformed frame command" ),
	frameElementPicked: ( { id }, sender ) =>
		Number.isSafeInteger( id ) && id >= 0
			? forwardElementsPick( tabIdOf( sender ), frameIdOf( sender ), id )
			: rejected( "Malformed pick" ),
	expectElementsPick: ( { tabId } ) =>
		isFiniteNumber( tabId ) ? expectElementsPick( tabId ) : rejected( "Malformed pick" ),
	frameUrls: async ( { tabId } ) =>
		isFiniteNumber( tabId ) && await mayEvaluateIn( tabId ) ? frameUrls( tabId ) : [],
	frameUrl: async ( { tabId, token } ) =>
		isFiniteNumber( tabId ) && isShortText( token ) && await mayEvaluateIn( tabId )
			? frameUrlOfToken( tabId, token )
			: null,
	setRootVariable: async ( { tabId, frame, name, value } ) => {
		if (
			!isFiniteNumber( tabId )
			|| ( frame !== null && !isShortText( frame ) )
			|| !isShortText( name )
			|| !name.startsWith( "--" )
			|| ( value !== null && !isShortText( value ) )
		) {
			return rejected( "Malformed variable" );
		}
		const command: RuntimeCommand = { type: "runtime:setRootVariable", frame, name, value };
		await chrome.tabs.sendMessage( tabId, command, { frameId: 0 } ).catch( () => null );
		return true;
	},
	frameCapture: ( { token, selector }, sender ) =>
		isShortText( token ) && isShortText( selector )
			? captureInFrame( tabIdOf( sender ), { type: "frame:capture", token, selector } )
			: rejected( "Malformed capture request" ),
	frameSnapTargets: ( { token, points, extended }, sender ) =>
		isShortText( token ) && isSnapPoints( points )
			? snapTargetsInFrame( tabIdOf( sender ), {
				type: "frame:snapTargets",
				token,
				points: points.map( ( { x, y } ) => ( { x, y } ) ),
				extended: extended === true
			} )
			: rejected( "Malformed snap request" ),
	frameBoxes: ( { boxes, scroll }, sender ) =>
		isFrameBoxUpdate( { boxes, scroll } )
			? forwardFrameBoxes( tabIdOf( sender ), frameIdOf( sender ), { boxes, scroll } )
			: rejected( "Malformed frame boxes" ),
	frameJoin: async ( { hasAgent, token, scriptable }, sender ) => {
		if ( !isShortText( token ) ) return rejected( "Malformed join" );
		const tabId = tabIdOf( sender );
		const frameId = frameIdOf( sender );
		await whenTopFrameHandled( tabId );
		const joined = await joinFrame( tabId, frameId, {
			hasAgent: hasAgent === true,
			token,
			scriptable: scriptable === true
		} );
		if ( joined && scriptable === true ) void injectMainWorldHooksInto( tabId, frameId );
		return joined;
	},
	frameAgentReady: ( _request, sender ) => readFrameState( tabIdOf( sender ) ),
	frameStateChanged: async ( { state }, sender ) => {
		if ( !isFrameState( state ) ) return rejected( "Malformed frame state" );
		await setFrameState( tabIdOf( sender ), state );
		void announceStatus( tabIdOf( sender ) );
		return true;
	},
	frameKey: ( { key, phase, shiftKey }, sender ) =>
		isForwardedKey( key ) && isOneOf( keyPhases, phase ) && typeof shiftKey === "boolean"
			? forwardKeyToTop( tabIdOf( sender ), { key, phase, shiftKey } )
			: rejected( "Malformed key" ),
	layerChanged: ( { active }, sender ) => setLayerActive( tabIdOf( sender ), active ),
	layerFailed: ( { reason }, sender ) =>
		typeof reason === "string"
			? setLayerError( tabIdOf( sender ), reason.slice( 0, 300 ) )
			: rejected( "Malformed failure" ),
	selectionChanged: ( { selection }, sender ) => setSelection( tabIdOf( sender ), selection ),
	setPrematureInjection: async ( { enabled } ) => {
		if ( typeof enabled !== "boolean" ) return rejected( "Malformed setting" );
		await setPrematureInjection( enabled );
		await syncUserScripts();
		return true;
	},
	expectGrant: ( { reload } ) =>
		typeof reload === "boolean" ? expectGrant( reload ) : rejected( "Malformed grant" ),
	devtoolsNavigated: async ( { tabId } ) =>
		isFiniteNumber( tabId )
		&& !await readPrematureInjection()
		&& await wasStartedFromDevtools( tabId )
		&& await injectAndAwaitTopFrame( tabId ),
	devtoolsMayEvaluate: async ( { tabId } ) =>
		isFiniteNumber( tabId ) && await mayEvaluateIn( tabId ),
	injectNewFrames: async ( _request, sender ) => {
		const tabId = tabIdOf( sender );
		return !await readPrematureInjection()
			&& await isDevtoolsSessionLive( tabId )
			&& await injectNewFramesOnce( tabId );
	},
	scanTokens: ( { tabId } ) => queryRuntime( tabId, { type: "runtime:scanTokens" } ),
	scanColors: ( { tabId, countsOpacity } ) =>
		queryRuntime( tabId, {
			type: "runtime:scanColors",
			countsOpacity: countsOpacity === true
		} ),
	fetchAssets: ( { urls } ) => fetchAssets( urls ),
	fetchSource: ( { url } ) => fetchSource( url ),
	treeChildren: ( { tabId, node, start, count } ) =>
		isNodeRef( node ) && isFiniteNumber( start ) && isFiniteNumber( count )
			? peekRuntime( tabId, { type: "runtime:treeChildren", node, start, count } )
			: rejected( "Not a tree node" ),
	motionTrace: ( { action }, sender ) =>
		action === "start"
			? startMotionTrace( tabIdOf( sender ), frameIdOf( sender ) )
			: stopMotionTrace( tabIdOf( sender ), frameIdOf( sender ) ),
	componentCaptured: ( { capture }, sender ) =>
		JSON.stringify( capture ).length <= maxCaptureLength
			? setCapturedComponent( tabIdOf( sender ), capture )
			: rejected( "Capture is too large" ),
	showTokenUsage: async ( { tabId, names } ) =>
		await queryRuntime( tabId, { type: "runtime:showTokenUsage", names } ) ?? 0,
	capturePixels: ( _request, sender ) => capturePixels( tabIdOf( sender ) ),
	pixelEdges: ( _request, sender ) => findPixelEdges( tabIdOf( sender ) ),
	motionSnapshot: ( { tabId, scope } ) =>
		peekRuntime( tabId, {
			type: "runtime:motionSnapshot",
			scope: scope === "selection" ? "selection" : "page"
		} ),
	layerStateChanged: ( { state }, sender ) =>
		isLayerState( state )
			? setLayerState( tabIdOf( sender ), state )
			: rejected( "Malformed layer state" ),
	toolState: ( { tabId, tool } ) =>
		tool === "Ruler" || tool === "Page"
			? queryRuntime( tabId, { type: "runtime:toolState", tool } )
			: rejected( "Unknown tool" ),
	showLayer: ( { tabId } ) => showLayer( tabId ),
	recordingPart: ( { tabId, part } ) =>
		isFiniteNumber( tabId ) && Number.isInteger( part ) && part >= 0
			? peekRuntime( tabId, { type: "runtime:recordingPart", part } )
			: rejected( "Malformed recording request" ),
	changes: ( { tabId } ) =>
		isFiniteNumber( tabId )
			? peekRuntime( tabId, { type: "runtime:changes" } )
			: rejected( "Malformed changes request" ),
	captureScreen: ( { tabId } ) => peekRuntime( tabId, { type: "runtime:captureScreen" } ),
	siteData: ( { tabId, operation } ) =>
		isFiniteNumber( tabId ) && isSiteDataOperation( operation )
			? runSiteData( tabId, operation )
			: rejected( "Malformed site data operation" ),
	cookies: ( { tabId, operation } ) =>
		isFiniteNumber( tabId ) && isCookieOperation( operation )
			? runCookies( tabId, operation )
			: rejected( "Malformed cookie operation" ),
	resetSite: ( { tabId } ) =>
		isFiniteNumber( tabId ) ? resetSite( tabId ) : rejected( "Malformed reset" ),
	profileStart: ( { tabId } ) =>
		isFiniteNumber( tabId ) ? startProfile( tabId ) : rejected( "Malformed profile request" ),
	profileStop: ( { tabId, label } ) =>
		isFiniteNumber( tabId ) && typeof label === "string"
			? stopProfile( tabId, label.slice( 0, 120 ) )
			: rejected( "Malformed profile request" ),
	sweepArchive: () => sweepExpired(),
	userScripts: async ( { operation } ) =>
		isUserScriptOperation( operation )
			? await runUserScripts( operation )
			: rejected( "Malformed user script operation" )
};

const handle = <Type extends RequestType>( request: RequestOf<Type>, sender: Sender ) =>
	allows[senderPolicies[request.type]]( sender )
		? ( handlers[request.type] as Handler<Type> )( request, sender )
		: rejected( `${request.type} is not allowed from this sender` );

const isKnownRequest = ( request: unknown ): request is AnyRequest =>
	typeof request === "object"
	&& request !== null
	&& "type" in request
	&& typeof request.type === "string"
	&& Object.hasOwn( handlers, request.type );

chrome.runtime.onMessage.addListener( ( request: unknown, sender, sendResponse ) => {
	if ( !isKnownRequest( request ) ) return false;
	Promise
		.resolve()
		.then( () => handle( request, sender ) )
		.then( sendResponse, () => sendResponse( null ) );
	return true;
} );

const mayTouchTab = async ( tabId: number ) =>
	await readPrematureInjection() || await isDevtoolsSessionLive( tabId );

chrome.tabs.onUpdated.addListener( async ( tabId, change ) => {
	if (
		change.status === "loading"
		&& !await hasSiteAccess( ( await chrome.tabs.get( tabId ) ).url ?? "" )
		&& await mayTouchTab( tabId )
	) {
		void resumeAfterNavigation( tabId );
	}
	if ( change.status || change.url ) void announceStatus( tabId );
} );

chrome.tabs.onActivated.addListener( ( { tabId } ) => void announceStatus( tabId ) );

const disposeTab = async ( tabId: number ) => {
	forgetPixels( tabId );
	forgetProfile( tabId );
	await Promise.all( [
		forgetStartedFromDevtools( tabId ),
		forgetTabState( tabId ),
		forgetFrameState( tabId ),
		forgetState( tabId )
	] );
};

chrome.tabs.onRemoved.addListener( ( tabId ) => void disposeTab( tabId ) );

const refreshWatchedTabs = async ( isGranted: boolean ) => {
	await syncRegistrations();
	for ( const tabId of watchedTabIds() ) {
		if ( isGranted && await readPrematureInjection() ) await injectIntoOpenTab( tabId );
		void announceStatus( tabId );
	}
};

chrome.permissions.onAdded.addListener( ( { origins } ) => {
	void reloadGrantedTabs( origins ?? [] );
	void refreshWatchedTabs( true );
	listenToUserScripts();
	void syncUserScripts();
} );
chrome.permissions.onRemoved.addListener( () => void refreshWatchedTabs( false ) );
chrome.runtime.onInstalled.addListener( () => {
	void syncRegistrations();
	void syncUserScripts();
	void sweepCapturedFiles();
} );
chrome.runtime.onStartup.addListener( () => {
	void syncRegistrations();
	void syncUserScripts();
	void sweepExpired();
	void sweepCapturedFiles();
} );
void chrome.alarms.get( archiveSweepAlarm ).then( ( alarm ) => {
	if ( !alarm ) void chrome.alarms.create( archiveSweepAlarm, { periodInMinutes: 24 * 60 } );
} );
chrome.alarms.onAlarm.addListener( ( { name } ) => {
	if ( name === archiveSweepAlarm ) void sweepExpired();
} );

listenToUserScripts();
const settleStaleLayer = ( tabId: number ) =>
	runExclusive( tabId, async () => {
		if ( await readPrematureInjection() ) return;
		if ( await peekRuntime( tabId, { type: "runtime:isShown" } ) === true ) {
			if ( await isDevtoolsSessionLive( tabId ) ) await injectNewFramesOnce( tabId );
			return;
		}
		await setLayerActive( tabId, false );
		await forgetFrameState( tabId );
	} );

const hideCommand: RuntimeCommand = { type: "runtime:hide" };

const endDevtoolsSession = ( tabId: number ) =>
	runExclusive( tabId, async () => {
		await chrome.tabs.sendMessage( tabId, hideCommand, { frameId: 0 } ).catch( () => null );
		await forgetStartedFromDevtools( tabId );
	} );

chrome.runtime.onConnect.addListener( ( port ) => {
	if ( !port.sender || !isExtensionPage( port.sender ) ) {
		port.disconnect();
		return;
	}
	if ( port.name === panelPortName ) acceptPanelPort( port );
	else if ( port.name === enginePortName ) acceptEngineHost( port );
	else if ( port.name === devtoolsSessionPortName ) {
		acceptDevtoolsSession( port, {
			onOpened: ( tabId ) => void settleStaleLayer( tabId ),
			onClosed: ( tabId ) => void endDevtoolsSession( tabId )
		} );
	} else port.disconnect();
} );
