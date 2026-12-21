import { embedAssets } from "../core/capture/assets";
import { createHandlerMark } from "../core/capture/interaction/handlerMark";
import { createCaptureMode } from "../core/capture/mode";
import { createPageSaver } from "../core/capture/page/pageSnapshot";
import { formatColor } from "../core/color/colorFormat";
import { rgbOfHex } from "../core/color/cssColor";
import { scanColorsEverywhere } from "../core/color/frameColorScan";
import { createLoupeMode } from "../core/color/loupe";
import { createPixelSource } from "../core/color/pixels";
import { createTreeReader } from "../core/elements/elementExtras";
import { createNodeIds } from "../core/elements/nodeIds";
import { createElementsPicker, devtoolsFrameParts } from "../core/frames/devtoolsApi";
import { createFrameClient } from "../core/frames/frameClient";
import { createFrameSync } from "../core/frames/frameSync";
import { isFrameElement } from "../core/frames/frames";
import { copyText } from "../core/input/clipboard";
import { createFocusLossWatch } from "../core/input/focusLoss";
import { createHeldKeys } from "../core/input/heldKeys";
import type { ShortcutActions } from "../core/input/shortcuts";
import { actionForKey, captureShortcuts, passThroughKey } from "../core/input/shortcuts";
import type { Rect } from "../core/overlay/geometry";
import { createOverlay } from "../core/overlay/overlay";
import { createShield } from "../core/overlay/shield";
import { createChanges } from "../core/page/changeSources";
import { whenDocumentReady } from "../core/page/documentReady";
import { colorSchemeChanges, pauseChanges, pinChanges, speedChanges, tokenUsageChanges, variableChanges } from "../core/page/liveChanges";
import { createPageFreeze } from "../core/page/pageFreeze";
import { createPersistence } from "../core/page/persistence";
import { createColorSchemeSwitch, systemColorScheme } from "../core/styles/colorScheme";
import { createPageStyles } from "../core/styles/pageStyles";
import { createStatePins } from "../core/styles/statePins";
import { createVariableEdits } from "../core/styles/variableEdits";
import { createPageTokenScan } from "../core/tokens/pageTokens";
import { withEditedValue } from "../core/tokens/scan";
import { createTokenUsageHighlight } from "../core/tokens/usageHighlight";
import type { PointerHandlers } from "../core/tool";
import type { ComponentCapture } from "../shared/capture/components";
import { isPageCaptureOptions } from "../shared/capture/pageCapture";
import type { ScreenCapture } from "../shared/capture/screens";
import { oppositeOf } from "../shared/color/colorScheme";
import { rememberPickedColor } from "../shared/color/pickedColors";
import type { FrameState } from "../shared/frames/frames";
import type { LayerState, ToolToggle } from "../shared/layer";
import { defaultMotionState } from "../shared/motion/timeScaleProtocol";
import { onOrphaned } from "../shared/orphan";
import { restoredFrom } from "../shared/persistenceProtocol";
import type { ColorFormat, Preferences } from "../shared/preferences";
import { defaultPreferences, effectiveColorFormat, loadPreferences, watchPreferences } from "../shared/preferences";
import type { NodeRef } from "../shared/properties";
import type { AnyRuntimeQuery, ForwardedKeyPress, RuntimeCommand } from "../shared/protocol";
import { sendRequest } from "../shared/protocol";
import type { TokenScan } from "../shared/tokens/tokens";
import { createMotionEngine } from "../tools/motion/engine";
import { isSimulatingVision } from "../tools/page/visionLayer";
import { createToolRegistry, toolNames } from "../tools/registry";
import { createHost, createHostPlacement, removeOrphanedHosts } from "./host";
import { createPanelStyleSheet } from "./panelStyles";
import { createToast } from "./toast";
import { createToolbox } from "./toolbox";

const componentImageSide = 640;

export const mountStyleTools = async () => {
	removeOrphanedHosts();

	const persistence = createPersistence();
	const claimed = await persistence.claim();
	const { host, shadowRoot } = createHost();
	const overlay = createOverlay();
	const shield = createShield();
	const placement = createHostPlacement( host, shadowRoot, () => !shield.element.hidden );
	const pageStyles = createPageStyles();
	const heldKeys = createHeldKeys();
	let passesThrough = false;
	let panelPassesThrough = false;
	let capturePassesThrough = false;
	const applyPassThrough = () =>
		shield.setPassThrough( passesThrough || panelPassesThrough || capturePassesThrough );
	const focusLoss = createFocusLossWatch( () => {
		setPassThrough( false );
		heldKeys.clear();
	} );
	const watchFocusLoss = () => {
		if ( passesThrough || heldKeys.hasAny() ) focusLoss.arm();
		else focusLoss.disarm();
	};
	const setPassThrough = ( enabled: boolean ) => {
		if ( enabled === passesThrough ) return;
		passesThrough = enabled;
		applyPassThrough();
		watchFocusLoss();
	};
	const setPanelPassThrough = ( held: boolean ) => {
		panelPassesThrough = held;
		applyPassThrough();
	};
	const setCapturePassThrough = ( enabled: boolean ) => {
		capturePassesThrough = enabled;
		applyPassThrough();
	};
	heldKeys.onChange( watchFocusLoss );
	const frameSync = createFrameSync();
	const pins = createStatePins();
	const nodeIds = createNodeIds();
	const tree = createTreeReader( nodeIds, null );
	const frames = createFrameClient( tree );
	const pageFreeze = createPageFreeze( pins, claimed !== null );
	const variableEdits = createVariableEdits( pageStyles, claimed?.toolStates?.Variables );
	const pixels = createPixelSource(
		( hidden ) => {
			for ( const element of shadowRoot.children ) {
				if ( element === shield.element || element.matches( ".loupe" ) ) continue;
				if ( element instanceof HTMLElement || element instanceof SVGElement ) {
					element.style.visibility = hidden ? "hidden" : "";
				}
			}
		},
		() =>
			[ ...shadowRoot.querySelectorAll<HTMLElement>( ".loupe" ) ]
				.filter( ( loupe ) => !loupe.hidden )
				.map( ( loupe ) => loupe.getBoundingClientRect() )
	);
	const imageOfBox = async ( box?: Rect ) => {
		if ( !box ) return null;
		const left = Math.max( box.left, 0 );
		const top = Math.max( box.top, 0 );
		const width = Math.min( box.left + box.width, window.innerWidth ) - left;
		const height = Math.min( box.top + box.height, window.innerHeight ) - top;
		if ( width < 1 || height < 1 ) return null;
		await pixels.refresh();
		return pixels.crop( { left, top, width, height }, componentImageSide );
	};
	const captureScreen = async (): Promise<ScreenCapture | null> => {
		await pixels.refresh();
		const image = await pixels.crop( {
			left: 0,
			top: 0,
			width: window.innerWidth,
			height: window.innerHeight
		} );
		if ( !image ) return null;
		return {
			image,
			width: window.innerWidth,
			height: window.innerHeight,
			annotations: [
				...tools.get( "Ruler" ).annotations?.() ?? [],
				...tools.get( "Inspect" ).annotations?.() ?? []
			]
		};
	};
	const tokenUsage = createTokenUsageHighlight( overlay, host );
	let tokenScan: TokenScan | null = null;
	let shownTokenNames: string[] = [];

	const withRootEdits = ( scan: TokenScan ): TokenScan => {
		const edited = new Map(
			variableEdits
				.list()
				.filter( ( edit ) => edit.target === "root" )
				.map( ( edit ) => [ edit.name, edit.value ] )
		);
		if ( edited.size === 0 ) return scan;
		return {
			...scan,
			tokens: scan.tokens.map( ( token ) => {
				const value = edited.get( token.name );
				return value === undefined ? token : withEditedValue( token, value );
			} )
		};
	};

	const scanTokens = async () => {
		shownTokenNames = [];
		tokenScan = withRootEdits( await tokenUsage.scan() );
		return tokenScan;
	};

	const pageTokens = createPageTokenScan( frames, scanTokens );

	const showTokenUsage = async ( names: string[] ) => {
		const count = tokenUsage.show( names, await pageTokens.usageRects( names ) );
		shownTokenNames = count > 0 ? [ ...names ] : [];
		return count;
	};

	const loadTokens = async () =>
		( tokenScan?.url === location.href ? tokenScan : await scanTokens() ).tokens;
	const shareWithFrames = ( change: Partial<FrameState> ) => void frameSync.share( change );
	const isOurs = ( element: Element ) => element === host || element.getRootNode() === shadowRoot;
	const colorScheme = createColorSchemeSwitch( ( forced ) => {
		shareWithFrames( { colorScheme: forced } );
		refresh();
	} );
	const motion = createMotionEngine( {
		initial: restoredFrom( claimed?.toolStates?.Motion, defaultMotionState ),
		wasHookedEarly: claimed !== null,
		overlay,
		frames,
		isOurs,
		shareWithFrames,
		onPauseRequest: ( paused ) => setPaused( paused ),
		selection: () => tools.get( "Inspect" ).selection?.() ?? null,
		selectedNode: () => tools.get( "Inspect" ).selectedNode?.() ?? null
	} );
	if ( claimed ) pageStyles.suppressTransitionsBriefly();
	const tools = createToolRegistry( {
		host,
		shadowRoot,
		overlay,
		shield,
		heldKeys,
		pageStyles,
		pins,
		pixels,
		motion,
		variableEdits,
		colorScheme,
		tree,
		frames,
		wasHookedEarly: claimed !== null,
		shareWithFrames
	}, claimed?.toolStates ?? {} );

	let pauseCountdown: ReturnType<typeof setTimeout> | undefined;
	let isCountingDown = false;
	let isReportQueued = false;
	let releaseShortcuts = () => {};

	const layerState = (): LayerState => ( {
		mode: toolbox.mode(),
		timer: motion.hasTimer(),
		paused: pageFreeze.isFrozen(),
		colorScheme: colorScheme.forced()
	} );

	let lastReportedLayer = "";
	const reportLayer = () => {
		if ( isReportQueued || !host.isConnected ) return;
		isReportQueued = true;
		queueMicrotask( () => {
			isReportQueued = false;
			const state = layerState();
			const text = JSON.stringify( state );
			if ( text === lastReportedLayer ) return;
			lastReportedLayer = text;
			void sendRequest( { type: "layerStateChanged", state } );
		} );
	};

	const refresh = () => {
		const mode = toolbox.mode() ?? "none";
		if ( frameSync.current().mode !== mode ) void frameSync.share( { mode } );
		reportLayer();
	};

	const toast = createToast();
	const holdStill = async <Result>( work: () => Promise<Result> ) => {
		if ( pageFreeze.isFrozen() ) return work();
		await pageFreeze.set( true );
		motion.setFrozen( true );
		try {
			return await work();
		} finally {
			motion.setFrozen( false );
			await pageFreeze.set( false );
		}
	};
	const pageSaver = createPageSaver( {
		isOurs,
		pixels,
		holdStill,
		onStatus: ( text ) => toast.show( text )
	} );

	const stopCountdown = () => {
		clearTimeout( pauseCountdown );
		if ( isCountingDown ) shield.setPassThrough( false );
		isCountingDown = false;
	};

	const setPaused = async ( paused: boolean ) => {
		stopCountdown();
		if ( paused === pageFreeze.isFrozen() ) return;
		const frozenPage = pageFreeze.set( paused );
		shield.setBlocking( paused );
		motion.setFrozen( paused );
		pixels.forget();
		toast.show( paused ? "Paused" : "Resumed" );
		void frameSync.share( { frozen: paused } );
		refresh();
		await frozenPage;
	};

	const pauseAfter = ( seconds: number ) => {
		stopCountdown();
		if ( seconds <= 0 ) {
			void setPaused( true );
			return;
		}
		isCountingDown = true;
		shield.setPassThrough( true );
		let secondsLeft = Math.ceil( seconds );
		const tick = () => {
			if ( secondsLeft === 0 ) {
				void setPaused( true );
				return;
			}
			toast.show( `Pausing in ${secondsLeft}` );
			secondsLeft -= 1;
			pauseCountdown = setTimeout( tick, 1000 );
		};
		tick();
	};

	const capturedText = ( capture: ComponentCapture ) => {
		const prefix = `Captured "${capture.name}"`;
		if ( !capture.motion ) {
			return copiesJavaScript ? `${prefix}, no motion found` : prefix;
		}
		const { duration, loops, hasKeyframes, hasPointerScript } = capture.motion;
		const seconds = Math.round( duration / 100 ) / 10;
		const kept = [
			...( hasKeyframes ? [ loops ? `a ${seconds}s loop` : `${seconds}s of motion` ] : [] ),
			...( hasPointerScript ? [ "pointer motion" ] : [] )
		];
		return kept.length === 0
			? `${prefix}, no motion found`
			: `${prefix} with ${kept.join( " and " )}`;
	};

	const captureMode = createCaptureMode( {
		host,
		shadowRoot,
		overlay,
		shield,
		pixels,
		loadTokens,
		onStatus: ( text ) => toast.show( text ),
		copiesJavaScript: () => copiesJavaScript,
		setPassThrough: setCapturePassThrough,
		withHostAway: placement.withHostAway,
		onRefined: async ( refine ) => {
			if ( !latestCapture ) return;
			const refined = refine( latestCapture );
			if ( await sendRequest( { type: "componentCaptured", capture: refined } ) ) {
				latestCapture = refined;
			}
		},
		onCaptured: async ( capture, box, element, backdrop ) => {
			latestCapture = null;
			lastCapturedElement = element ?? null;
			const delivered = await sendRequest( {
				type: "componentCaptured",
				capture: { ...capture, isFinishing: true }
			} );
			if ( !delivered ) {
				toast.show( `"${capture.name}" couldn't reach DevTools` );
				return;
			}
			latestCapture = capture;
			toast.show( capturedText( capture ) );
			const embedding = embedAssets( capture ).catch( () => capture );
			const image = await imageOfBox( box ).catch( () => null );
			const backdropImage = await backdrop().catch( () => null );
			const embedded = await embedding;
			const finished = {
				...embedded,
				...( image ? { image } : {} ),
				...( backdropImage ? { backdropImage } : {} )
			};
			const updated = await sendRequest( { type: "componentCaptured", capture: finished } );
			if ( updated ) {
				latestCapture = finished;
				return;
			}
			toast.show( `"${capture.name}" is too large to keep its assets` );
			await sendRequest( { type: "componentCaptured", capture } );
		}
	} );

	let colorFormat: ColorFormat = defaultPreferences.colorFormat;
	let colorFormatOverride: ColorFormat | null = null;
	let copiesJavaScript = defaultPreferences.copiesJavaScript;
	let latestCapture: ComponentCapture | null = null;
	let lastCapturedElement: Element | null = null;
	const handlerMark = createHandlerMark();
	const copyPicked = async ( hex: string ) => {
		const text = await formatColor(
			rgbOfHex( hex ),
			effectiveColorFormat( colorFormat, colorFormatOverride )
		);
		await copyText( text );
		toast.show( `Copied ${text}` );
		await rememberPickedColor( hex );
	};

	const loupeMode = createLoupeMode( {
		host,
		shadowRoot,
		shield,
		pixels,
		holdsPixels: () => pageFreeze.isFrozen() || isSimulatingVision( shadowRoot ),
		onPicked: ( hex ) => void copyPicked( hex ),
		onStatus: ( text ) => toast.show( text )
	} );

	const modeHandlers = ( mode: { start: () => void; stop: () => void } ): PointerHandlers => ( {
		show: () => {},
		hide: () => {},
		take: mode.start,
		release: mode.stop
	} );

	const noHandlers = modeHandlers( { start: () => {}, stop: () => {} } );

	const toolbox = createToolbox( {
		select: tools.get( "Inspect" ).pointer ?? noHandlers,
		measure: tools.get( "Ruler" ).pointer ?? noHandlers,
		capture: modeHandlers( captureMode ),
		pick: modeHandlers( loupeMode )
	}, () => refresh() );

	let isWanted = claimed?.shown ?? true;

	const hide = () => {
		void setPaused( false );
		void pins.clear();
		setPanelPassThrough( false );
		releaseShortcuts();
		toolbox.hide();
		motion.stopWatching();
		overlay.stop();
		placement.detach();
		void frameSync.share( { active: false, restoring: false } );
		void sendRequest( { type: "layerChanged", active: false } );
	};

	const togglePause = () => setPaused( !pageFreeze.isFrozen() );

	const yieldToDevtoolsPicker = () => {
		if ( !toolbox.mode() ) return;
		toolbox.setMode( null );
		toast.show( "Mouse tool off while DevTools picks" );
	};

	const toggleTimer = () => {
		motion.setTimer( !motion.hasTimer() );
		toast.show( motion.hasTimer() ? `Motion at ${motion.getRate()}×` : "Motion settings off" );
	};

	const flipColorScheme = () => {
		colorScheme.set( colorScheme.forced() ? null : oppositeOf( systemColorScheme() ) );
		toast.show(
			colorScheme.forced() ? `Forced ${colorScheme.forced()}` : "System color scheme"
		);
	};

	const toggleTool = ( tool: ToolToggle ) => {
		if ( tool === "timer" ) toggleTimer();
		else if ( tool === "scheme" ) flipColorScheme();
		else if ( tool === "pause" ) void togglePause();
		else toolbox.toggle( tool );
	};

	let wantsShortcuts = true;
	const applyShortcuts = () => {
		releaseShortcuts();
		releaseShortcuts = () => {};
		if ( wantsShortcuts && host.isConnected ) {
			const release = captureShortcuts( { host, shadowRoot }, shortcutActions );
			releaseShortcuts = () => {
				release();
				setPassThrough( false );
			};
		}
	};
	const followPreferences = ( preferences: Preferences ) => {
		colorFormat = preferences.colorFormat;
		copiesJavaScript = preferences.copiesJavaScript;
		if ( preferences.pageShortcuts === wantsShortcuts ) return;
		wantsShortcuts = preferences.pageShortcuts;
		applyShortcuts();
	};
	void loadPreferences().then( followPreferences );
	watchPreferences( followPreferences );

	const shortcutActions: ShortcutActions = {
		select: () => toolbox.toggle( "select" ),
		measure: () => toolbox.toggle( "measure" ),
		capture: () => toolbox.toggle( "capture" ),
		pickColor: () => toolbox.toggle( "pick" ),
		toggleTimer,
		togglePause,
		flipColorScheme,
		passThrough: setPassThrough
	};

	const pressForwardedKey = ( { key, phase, shiftKey }: ForwardedKeyPress ) => {
		if ( key === "Alt" ) heldKeys.setHeld( key, phase === "down" );
		else if ( key === passThroughKey ) setPassThrough( phase === "down" );
		else if ( phase === "down" ) {
			const action = shiftKey ? undefined : actionForKey( shortcutActions, key );
			if ( action ) action();
			else if ( toolbox.mode() === "select" ) {
				tools.get( "Inspect" ).handleCommand?.( { type: "walkKey", key, shiftKey } );
			}
		}
	};

	const askNewFrame = ( { target }: Event ) => {
		if ( !( target instanceof Element ) || !isFrameElement( target ) ) return;
		void sendRequest( { type: "injectNewFrames" } );
		window.styleToolsBootstrap?.askFrame( target );
	};

	const resetAll = () => {
		void setPaused( false );
		tools.resetAll();
		variableEdits.reset();
		motion.reset();
		void pins.clear();
		handlerMark.unmark();
		tools.get( "Inspect" ).handleCommand?.( { type: "refreshSelection" } );
	};

	const refOf = ( element: Element ): NodeRef => ( { frame: null, id: nodeIds.idOf( element ) } );
	const clearTokenUsage = () => {
		tokenUsage.clear();
		shownTokenNames = [];
	};
	const changes = createChanges( [
		variableChanges( variableEdits, refOf ),
		pinChanges( pins, refOf ),
		colorSchemeChanges( colorScheme ),
		...toolNames.flatMap( ( name ) => tools.get( name ).changes ?? [] ),
		tokenUsageChanges( () => shownTokenNames, clearTokenUsage ),
		speedChanges( motion ),
		pauseChanges( () => pageFreeze.isFrozen(), () => setPaused( false ) )
	] );
	const revertChanges = async ( ids: string[] ) => {
		if ( await changes.revert( ids ) === 0 ) return;
		tools.get( "Inspect" ).handleCommand?.( { type: "refreshSelection" } );
		overlay.requestDraw();
	};

	const tearDownOrphan = () => {
		resetAll();
		releaseShortcuts();
		focusLoss.disarm();
		toolbox.hide();
		motion.stopWatching();
		overlay.stop();
		placement.detach();
	};
	onOrphaned( tearDownOrphan );

	const show = async () => {
		placement.attach();
		overlay.start();
		applyShortcuts();
		toolbox.show();
		overlay.requestDraw();
		void sendRequest( { type: "layerChanged", active: true } );
		refresh();
		void sendRequest( { type: "injectNewFrames" } );
		await frameSync.share( { active: true, restoring: false } );
		window.styleToolsBootstrap?.askChildFrames();
	};
	const showIfHidden = () => {
		isWanted = true;
		if ( !host.isConnected ) void show();
	};

	let isElementsPickInFrame = false;
	chrome.runtime.onMessage.addListener( ( command: RuntimeCommand ) => {
		if ( command.type === "runtime:hide" ) {
			isWanted = false;
			if ( host.isConnected ) hide();
		}
		if ( command.type === "runtime:frameJoined" ) {
			tools.get( "Inspect" ).handleCommand?.( command );
		}
		if ( !host.isConnected ) return false;
		if ( command.type === "runtime:key" ) pressForwardedKey( command );
		if ( command.type === "runtime:elementsPicked" ) {
			isElementsPickInFrame = true;
			tools.get( "Inspect" ).handleCommand?.( {
				type: "runtime:selectNode",
				node: command.node
			} );
		}
		if ( command.type === "runtime:motion" ) motion.run( command.action );
		if (
			command.type === "runtime:forceState"
			|| command.type === "runtime:previewTree"
			|| command.type === "runtime:selectNode"
			|| command.type === "runtime:setVariable"
			|| command.type === "runtime:setRootVariable"
		) {
			tools.get( "Inspect" ).handleCommand?.( command );
		}
		if ( command.type === "runtime:frameJoined" ) {
			tools.get( "Page" ).handleCommand?.( command );
		}
		if ( command.type === "runtime:pausePage" ) {
			if ( command.paused ) pauseAfter( command.delaySeconds );
			else void setPaused( false );
		}
		if ( command.type === "runtime:tool" ) toggleTool( command.tool );
		if ( command.type === "runtime:mode" ) toolbox.setMode( command.mode );
		if ( command.type === "runtime:holdPassThrough" ) setPanelPassThrough( command.held );
		if ( command.type === "runtime:toolAction" ) {
			tools.get( command.view.tool ).handleCommand?.( command );
		}
		if ( command.type === "runtime:frameBoxes" ) {
			frames.geometry.receive( command.token, command.boxes );
			tools.get( "Ruler" ).handleCommand?.( command );
		}
		if ( command.type === "runtime:keepOnReload" ) persistence.setEnabled( command.enabled );
		if ( command.type === "runtime:colorFormat" ) {
			colorFormatOverride = command.format;
			loupeMode.setFormat( command.format );
		}
		if ( command.type === "runtime:reset" ) resetAll();
		if ( command.type === "runtime:revertChanges" ) void revertChanges( command.ids );
		return false;
	} );
	chrome.runtime.onMessage.addListener( ( query: AnyRuntimeQuery, _sender, sendResponse ) => {
		if ( !host.isConnected ) return false;
		if ( query.type === "runtime:treeChildren" ) {
			void frames
				.childListOf( query.node, query.start, query.count )
				.then( sendResponse, () => sendResponse( null ) );
			return true;
		}
		if ( query.type === "runtime:scanColors" ) {
			void scanColorsEverywhere( frames, isOurs, query.countsOpacity === true ).then(
				sendResponse,
				() => sendResponse( null )
			);
			return true;
		}
		if ( query.type === "runtime:scanTokens" ) {
			void pageTokens.scan().then( sendResponse, () => sendResponse( null ) );
			return true;
		}
		if ( query.type === "runtime:motionSnapshot" ) {
			void motion.snapshot( query.scope ).then( sendResponse, () => sendResponse( null ) );
			return true;
		}
		if ( query.type === "runtime:captureScreen" ) {
			void captureScreen().then( sendResponse, () => sendResponse( null ) );
			return true;
		}
		if ( query.type === "runtime:isShown" ) {
			sendResponse( true );
		}
		if ( query.type === "runtime:recordingPart" ) {
			void motion.recordingPart( query.part ).then(
				sendResponse,
				() => sendResponse( null )
			);
			return true;
		}
		if ( query.type === "runtime:toolState" ) {
			sendResponse( tools.get( query.tool ).state?.() ?? null );
		}
		if ( query.type === "runtime:showTokenUsage" ) {
			void showTokenUsage( query.names ).then( sendResponse, () => sendResponse( 0 ) );
			return true;
		}
		if ( query.type === "runtime:changes" ) {
			void changes.list().then( sendResponse, () => sendResponse( null ) );
			return true;
		}
		if ( query.type === "runtime:capturePage" ) {
			if ( !isPageCaptureOptions( query.options ) ) {
				sendResponse( { saved: false, reason: "Malformed page capture" } );
				return false;
			}
			void pageSaver
				.save( query.label, query.attachesProfile, query.options )
				.then( sendResponse );
			return true;
		}
		return false;
	} );
	const pickFromElements = createElementsPicker( ( element ) => {
		isElementsPickInFrame = false;
		if ( isOurs( element ) ) {
			yieldToDevtoolsPicker();
			return "ours";
		}
		tools.get( "Inspect" ).handleCommand?.( { type: "selectElement", element } );
		return "selected";
	} );
	window.styleToolsDevtools = {
		select: ( recent, force ) =>
			host.isConnected
				? pickFromElements( recent, force && !isElementsPickInFrame )
				: "ignored",
		selected: () => ( host.isConnected ? tools.get( "Inspect" ).selection?.() ?? null : null ),
		elementOf: tree.elementOf,
		...devtoolsFrameParts,
		markCaptured: () => ( host.isConnected ? handlerMark.mark( lastCapturedElement ) : null ),
		unmarkCaptured: handlerMark.unmark
	};
	document.addEventListener( "load", askNewFrame, { capture: true } );
	persistence.collectFrom( () => ( {
		...tools.collectStates(),
		Motion: motion.state(),
		Variables: variableEdits.saveState()
	} ) );
	motion.onChange( refresh );
	shadowRoot.adoptedStyleSheets = [ createPanelStyleSheet() ];
	shadowRoot.append( overlay.canvas, shield.element, toast.element );
	await whenDocumentReady();
	if ( isWanted ) await show();
	else {
		const hasFrameEdits = Array.isArray( claimed?.toolStates.Inspect )
			&& claimed.toolStates.Inspect.length > 0;
		await frameSync.share( { restoring: hasFrameEdits } );
		window.styleToolsBootstrap?.askChildFrames();
	}
	if ( claimed?.persistent ) persistence.setEnabled( true );

	return { show: showIfHidden, hasPixels: pixels.hasSnapshot };
};
