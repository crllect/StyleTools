import { isFrameElement } from "../../../core/frames/frames";
import { allShadowRoots, shadowRootOf, shadowRootsWithin } from "../../../core/frames/shadowRoots";
import { addScopes, findAcross, forgetScopes, pageAnimations } from "../../../core/page/pageMotion";
import { createPageStyles } from "../../../core/styles/pageStyles";
import type { PinFlags } from "../../../core/styles/statePins";
import { createStatePins, flagsFor, mergeFlags } from "../../../core/styles/statePins";
import type { RecordingState } from "../../../shared/motion/motion";
import type { RecordingPart } from "../../../shared/motion/recording";
import { createPartReader, factsOf } from "../../../shared/motion/recording";
import { animatedSvgRoots } from "../svgMotion";
import { createCanvasRecorder } from "./canvasFrames";
import { createHoverTrack } from "./hoverTrack";
import type { AnimationSource, Change, ElementSample, FieldElement, RecordingData, ScrollSample, ValueSample } from "./recordingData";
import { animationKeyOf, animationSourceOf, isOnDocumentTimeline, replayHiddenAttribute, replayHiddenCss } from "./recordingData";
import { exportRecording, topRecordingSources } from "./recordingExport";
import type { Player, ReplayPins } from "./recordingPlayer";
import { createPlayer } from "./recordingPlayer";
import type { Marker, Sample } from "./recordingTracks";
import { bucketMarkers, pushSample } from "./recordingTracks";
import { createGhostSpans } from "./replayGhosts";
import { completeRecording } from "./savedFrames";

type RecorderOptions = {
	isOurs: ( node: Node ) => boolean;
	freeze: ( frozen: boolean ) => Promise<void>;
	ownMedia: ( media: HTMLMediaElement, owned: boolean ) => void;
	onChange: () => void;
};

type SampledElements = {
	media: HTMLMediaElement[];
	svgs: SVGSVGElement[];
	canvases: HTMLCanvasElement[];
};

type Replay = { data: RecordingData; player: Player };

const canvasEveryMs = 33;
const sampledListsRefreshMs = 1000;
const ownAttributePrefix = "data-st-";
const fieldSelector = "input, textarea, select";
const replayHiddenStyleName = "replayHiddenFrames";
const frameSourceAttributes = [ "src", "srcdoc" ];

const holdsFrames = ( node: Node ): node is Element =>
	node instanceof Element
	&& ( isFrameElement( node ) || node.querySelector( "iframe, frame" ) !== null );

const isFrameSourceChange = ( record: MutationRecord ) =>
	record.target instanceof Element
	&& isFrameElement( record.target )
	&& frameSourceAttributes.includes( record.attributeName ?? "" );

const trackOf = <Key, Entry>( tracks: Map<Key, Entry[]>, key: Key ) => {
	const known = tracks.get( key );
	if ( known ) return known;
	const created: Entry[] = [];
	tracks.set( key, created );
	return created;
};

const isField = ( element: Element | null ): element is FieldElement =>
	element instanceof HTMLInputElement
	|| element instanceof HTMLTextAreaElement
	|| element instanceof HTMLSelectElement;

const livePins = (): ReplayPins => {
	const statePins = createStatePins();
	void statePins.prepare();
	return {
		show: ( hover, focus ) => {
			const flags: PinFlags = new Map();
			hover.forEach( ( element ) => mergeFlags( flags, flagsFor( element, "hover" ) ) );
			if ( focus ) mergeFlags( flags, flagsFor( focus, "focus" ) );
			statePins.show( flags );
		},
		clear: () => void statePins.clear()
	};
};

export const createRecorder = ( { isOurs, freeze, ownMedia, onChange }: RecorderOptions ) => {
	let svgTracks = new Map<SVGSVGElement, Sample[]>();
	const hoverTrack = createHoverTrack( isOurs );
	const canvasFrames = createCanvasRecorder();
	const replayStyles = createPageStyles();
	const ghostSpans = createGhostSpans();
	let focusTrack: ElementSample[] = [];
	let valueTrack: ValueSample[] = [];
	let sampled: SampledElements = { media: [], svgs: [], canvases: [] };
	let sampledAt = -Infinity;
	const elementIds = new WeakMap<object, number>();
	let nextId = 1;
	let phase: RecordingState["phase"] = "idle";
	let startedAt = 0;
	let recordsCanvas = true;
	let animationTracks = new Map<string, Sample[]>();
	let animationSources = new Map<string, AnimationSource>();
	let mediaTracks = new Map<HTMLMediaElement, Sample[]>();
	let windowScroll: ScrollSample[] = [];
	let elementScroll = new Map<Element, ScrollSample[]>();
	let imageTimes = new Map<HTMLImageElement, number>();
	let changes: Change[] = [];
	let markers: Marker[] = [];
	let observer: MutationObserver | null = null;
	let frame: number | null = null;
	let lastCanvasAt = -Infinity;
	let lastSampleAt = -Infinity;
	let listeners: AbortController | null = null;
	let replay: Replay | null = null;
	let isExporting = false;
	let isStopping = false;
	let endsAt = Infinity;

	const idOf = ( target: object ) => {
		const known = elementIds.get( target );
		if ( known ) return known;
		const id = nextId++;
		elementIds.set( target, id );
		return id;
	};

	const keyOf = ( animation: Animation ) => {
		const source = animationSourceOf( animation );
		const key = animationKeyOf(
			source,
			source.owner ? idOf( source.owner ) : 0,
			idOf( animation )
		);
		if ( !animationSources.has( key ) ) animationSources.set( key, source );
		return key;
	};

	const now = () => Math.min( performance.now() - startedAt, endsAt );

	const numeric = ( time: CSSNumberish | null ) => ( typeof time === "number" ? time : null );

	const isPageElement = ( element: Element ) => !isOurs( element );

	const sampledElements = () => {
		const at = performance.now();
		if ( at - sampledAt < sampledListsRefreshMs ) return sampled;
		sampledAt = at;
		sampled = {
			media: findAcross<HTMLMediaElement>( "video, audio" ).filter( isPageElement ),
			svgs: animatedSvgRoots(),
			canvases: findAcross<HTMLCanvasElement>( "canvas" ).filter( isPageElement )
		};
		return sampled;
	};

	const hasPixels = ( canvas: HTMLCanvasElement ) =>
		canvas.isConnected && canvas.width > 0 && canvas.height > 0;

	const sampleAt = ( time: number ) => {
		lastSampleAt = time;
		for ( const animation of pageAnimations() ) {
			if ( !isOnDocumentTimeline( animation ) ) continue;
			const key = keyOf( animation );
			ghostSpans.note( key, animation, time );
			pushSample( trackOf( animationTracks, key ), {
				time,
				value: numeric( animation.currentTime ),
				isRunning: animation.playState === "running" && animation.playbackRate !== 0
			} );
		}
		const { media, svgs, canvases } = sampledElements();
		for ( const element of media ) {
			pushSample( trackOf( mediaTracks, element ), {
				time,
				value: element.currentTime * 1000,
				isRunning: !element.paused
			} );
		}
		for ( const svg of svgs ) {
			pushSample( trackOf( svgTracks, svg ), {
				time,
				value: svg.getCurrentTime() * 1000,
				isRunning: !svg.animationsPaused()
			} );
		}
		const lastScroll = windowScroll.at( -1 );
		if ( !lastScroll || lastScroll.x !== window.scrollX || lastScroll.y !== window.scrollY ) {
			windowScroll.push( { time, x: window.scrollX, y: window.scrollY } );
		}
		if ( recordsCanvas && time - lastCanvasAt >= canvasEveryMs ) {
			lastCanvasAt = time;
			canvasFrames.sample( time, canvases.filter( hasPixels ) );
		}
	};

	const sampleFrame = ( frameTime: number ) => {
		const time = frameTime - startedAt;
		if ( time > lastSampleAt ) sampleAt( time );
		frame = requestAnimationFrame( sampleFrame );
	};

	let observedRoots = new WeakSet<Node>();

	const isPageImage = ( node: unknown ): node is HTMLImageElement =>
		node instanceof HTMLImageElement && !isOurs( node );

	const noteImage = ( image: HTMLImageElement, time: number ) => {
		if ( imageTimes.has( image ) ) return;
		imageTimes.set( image, Math.max( 0, Math.min( time, endsAt ) ) );
	};

	const noteLoadedImages = ( root: Element, time: number ) => {
		const candidates = [
			...( root instanceof HTMLImageElement ? [ root ] : [] ),
			...root.querySelectorAll<HTMLImageElement>( "img" ),
			...shadowRootsWithin( root ).flatMap( ( shadow ) => [
				...shadow.querySelectorAll<HTMLImageElement>( "img" )
			] )
		];
		for ( const image of candidates ) {
			if ( isPageImage( image ) && image.complete && image.naturalWidth > 0 ) {
				noteImage( image, time );
			}
		}
	};

	const onImageLoad = ( event: Event ) => {
		const image = event.target;
		if ( isPageImage( image ) ) noteImage( image, now() );
	};

	const listenWithin = ( root: ShadowRoot ) => {
		if ( !listeners ) return;
		const options = { capture: true, passive: true, signal: listeners.signal };
		root.addEventListener( "scroll", onScroll, options );
		root.addEventListener( "change", onInput, options );
		root.addEventListener( "load", onImageLoad, options );
	};

	const observeRoot = ( root: Document | ShadowRoot ) => {
		if ( !observer || observedRoots.has( root ) ) return;
		observedRoots.add( root );
		observer.observe( root, {
			subtree: true,
			childList: true,
			attributes: true,
			attributeOldValue: true,
			characterData: true,
			characterDataOldValue: true
		} );
		if ( root instanceof ShadowRoot ) listenWithin( root );
	};

	const observeShadowsWithin = ( element: Element ) => {
		for ( const candidate of [ element, ...element.querySelectorAll( "*" ) ] ) {
			const root = shadowRootOf( candidate );
			if ( !root ) continue;
			const roots = [ root, ...allShadowRoots( root ) ];
			roots.forEach( observeRoot );
			addScopes( roots );
		}
	};

	const recordMutations = ( records: MutationRecord[] ) => {
		const time = now();
		for ( const record of records ) {
			for ( const node of record.addedNodes ) {
				if ( !( node instanceof Element ) || isOurs( node ) ) continue;
				observeShadowsWithin( node );
				noteLoadedImages( node, time );
				sampledAt = -Infinity;
			}
		}
		const pendingAfter = new Map<string, Change>();
		for ( const record of records ) {
			if ( isOurs( record.target ) ) continue;
			if ( record.type === "attributes" && record.target instanceof Element ) {
				const name = record.attributeName ?? "";
				if ( name.startsWith( ownAttributePrefix ) || isFrameSourceChange( record ) ) {
					continue;
				}
				if (
					record.target instanceof HTMLImageElement
					&& isPageImage( record.target )
					&& ( name === "src" || name === "srcset" )
					&& record.target.complete
					&& record.target.naturalWidth > 0
				) {
					noteImage( record.target, time );
				}
				const change: Change = {
					time,
					kind: "attribute",
					target: record.target,
					name,
					namespace: record.attributeNamespace,
					before: record.oldValue,
					after: null
				};
				const key = `${idOf( record.target )}:${record.attributeNamespace ?? ""}:${name}`;
				const earlier = pendingAfter.get( key );
				if ( earlier?.kind === "attribute" ) earlier.after = record.oldValue;
				pendingAfter.set( key, change );
				changes.push( change );
			} else if (
				record.type === "characterData" && record.target instanceof CharacterData
			) {
				const change: Change = {
					time,
					kind: "text",
					target: record.target,
					before: record.oldValue ?? "",
					after: ""
				};
				const key = `text:${idOf( record.target )}`;
				const earlier = pendingAfter.get( key );
				if ( earlier?.kind === "text" ) earlier.after = record.oldValue ?? "";
				pendingAfter.set( key, change );
				changes.push( change );
			} else if ( record.type === "childList" ) {
				const pageAdded = [ ...record.addedNodes ].filter( ( node ) => !isOurs( node ) );
				const added = pageAdded.filter( ( node ) => !holdsFrames( node ) );
				const removed = [ ...record.removedNodes ].filter( ( node ) =>
					!isOurs( node ) && !holdsFrames( node )
				);
				for ( const framed of pageAdded.filter( holdsFrames ) ) {
					changes.push( {
						time,
						kind: "attribute",
						target: framed,
						name: replayHiddenAttribute,
						namespace: null,
						before: "",
						after: null
					} );
				}
				if ( added.length === 0 && removed.length === 0 ) continue;
				changes.push( {
					time,
					kind: "children",
					target: record.target,
					added,
					removed,
					next: record.nextSibling
				} );
			}
		}
		for ( const change of pendingAfter.values() ) {
			if ( change.kind === "attribute" ) {
				change.after = change.target.getAttributeNS( change.namespace, change.name );
			}
			if ( change.kind === "text" ) change.after = change.target.data;
		}
	};

	const onScroll = ( event: Event ) => {
		const target = event.target;
		if ( !( target instanceof Element ) || isOurs( target ) ) return;
		if ( target === document.documentElement || target === document.scrollingElement ) return;
		const track = elementScroll.get( target ) ?? [];
		elementScroll.set( target, track );
		track.push( { time: now(), x: target.scrollLeft, y: target.scrollTop } );
	};

	const mark = ( kind: string ) => () => {
		markers.push( { time: now(), kind } );
	};

	const pageTargetOf = ( event: Event ) => {
		const target = event.composedPath()[0];
		return target instanceof Element && !isOurs( target ) ? target : null;
	};

	const onFocus = ( event: FocusEvent ) => {
		focusTrack.push( { time: now(), element: pageTargetOf( event ) } );
		mark( "focus" )();
	};

	const onBlur = () => focusTrack.push( { time: now(), element: null } );

	const onInput = ( event: Event ) => {
		const element = pageTargetOf( event );
		if ( isField( element ) ) valueTrack.push( { time: now(), element, value: element.value } );
	};

	const start = () => {
		if ( isStopping ) return;
		if ( phase === "replay" ) leave();
		forgetScopes();
		animationTracks = new Map();
		animationSources = new Map();
		mediaTracks = new Map();
		windowScroll = [];
		elementScroll = new Map();
		imageTimes = new Map();
		canvasFrames.clear();
		ghostSpans.clear();
		changes = [];
		markers = [];
		lastCanvasAt = -Infinity;
		sampledAt = -Infinity;
		focusTrack = [];
		valueTrack = findAcross<FieldElement>( fieldSelector )
			.filter( isPageElement )
			.map( ( element ) => ( { time: 0, element, value: element.value } ) );
		startedAt = performance.now();
		endsAt = Infinity;
		phase = "recording";
		svgTracks = new Map();
		listeners = new AbortController();
		const options = { capture: true, passive: true, signal: listeners.signal };
		observedRoots = new WeakSet();
		observer = new MutationObserver( recordMutations );
		observeRoot( document );
		allShadowRoots().forEach( observeRoot );
		hoverTrack.start( startedAt, listeners.signal );
		document.addEventListener( "scroll", onScroll, options );
		document.addEventListener( "load", onImageLoad, options );
		window.addEventListener( "pointerdown", mark( "pointer" ), options );
		window.addEventListener( "keydown", mark( "key" ), options );
		window.addEventListener( "focusin", onFocus, options );
		window.addEventListener( "focusout", onBlur, options );
		window.addEventListener( "input", onInput, options );
		window.addEventListener( "change", onInput, options );
		lastSampleAt = -Infinity;
		for ( const element of findAcross<Element>( "*" ) ) {
			if ( isOurs( element ) ) continue;
			if (
				element instanceof HTMLImageElement && element.complete && element.naturalWidth > 0
			) {
				noteImage( element, 0 );
			}
			if ( element === document.documentElement || element === document.body ) continue;
			if ( element.scrollTop !== 0 || element.scrollLeft !== 0 ) {
				elementScroll.set( element, [ {
					time: 0,
					x: element.scrollLeft,
					y: element.scrollTop
				} ] );
			}
		}
		sampleAt( 0 );
		frame = requestAnimationFrame( sampleFrame );
		onChange();
	};

	const recordingData = ( duration: number ): RecordingData => ( {
		duration,
		changes,
		animationTracks,
		animationSources,
		ghostSpans: ghostSpans.spans(),
		endRunning: new Map(
			[ ...animationTracks ].map( ( [ key, track ] ) => [
				key,
				track.at( -1 )?.isRunning ?? false
			] )
		),
		mediaTracks,
		svgTracks,
		windowScroll,
		elementScroll,
		canvasFrames: canvasFrames.frames(),
		images: [ ...imageTimes ]
			.map( ( [ element, time ] ) => ( { time, element } ) )
			.sort( ( first, second ) => first.time - second.time ),
		hover: hoverTrack.samples(),
		focus: focusTrack,
		values: valueTrack,
		endValues: new Map( valueTrack.map( ( { element } ) => [ element, element.value ] ) ),
		markers
	} );

	const stop = async () => {
		if ( phase !== "recording" || isStopping ) return;
		isStopping = true;
		endsAt = Math.max( now(), lastSampleAt );
		sampleAt( endsAt );
		if ( frame !== null ) cancelAnimationFrame( frame );
		frame = null;
		listeners?.abort();
		listeners = null;
		await freeze( true ).catch( () => undefined );
		recordMutations( observer?.takeRecords() ?? [] );
		observer?.disconnect();
		observer = null;
		isStopping = false;
		const data = recordingData( endsAt );
		const player = createPlayer( data, {
			animations: pageAnimations,
			idOf,
			pins: livePins(),
			scrollWindow: ( x, y ) => window.scrollTo( { left: x, top: y, behavior: "instant" } ),
			holdsMotion: false,
			drawsCanvases: true,
			ownMedia,
			onChange
		}, "end" );
		replay = { data, player };
		replayStyles.setEverywhere( replayHiddenStyleName, replayHiddenCss );
		savedParts.reset();
		phase = "replay";
		onChange();
	};

	const leave = () => {
		if ( phase !== "replay" || !replay || isExporting ) return;
		replay.player.finish();
		replayStyles.remove( replayHiddenStyleName );
		replay = null;
		savedParts.reset();
		changes = [];
		phase = "idle";
		void freeze( false );
		onChange();
	};

	const exporting = async <Result>( work: () => Promise<Result> ) => {
		isExporting = true;
		try {
			return await work();
		} catch {
			return null;
		} finally {
			isExporting = false;
		}
	};

	const exportSnapshot = async () => {
		const current = replay;
		return current
			? exporting( () => exportRecording( current.data, current.player, isOurs ) )
			: null;
	};

	const savedParts = createPartReader( async () => {
		const current = replay;
		if ( !current ) return null;
		const saved = await exporting( async () =>
			completeRecording(
				await exportRecording( current.data, current.player, isOurs ),
				topRecordingSources
			)
		);
		return saved ? { text: JSON.stringify( saved ), meta: factsOf( saved ) } : null;
	} );

	const exportPart = async ( part: number ): Promise<RecordingPart | null> => {
		const read = replay ? await savedParts.read( part ) : null;
		return read ? { text: read.text, parts: read.parts, facts: read.meta } : null;
	};

	const state = (): RecordingState => {
		const shown = replay?.player.state();
		const duration = shown?.duration ?? ( phase === "recording" ? now() : 0 );
		return {
			phase,
			startedAt,
			duration,
			position: shown?.position ?? 0,
			direction: shown?.direction ?? 0,
			speed: shown?.speed ?? 1,
			recordsCanvas,
			changes: shown?.changes ?? changes.length,
			markers: shown?.markers ?? bucketMarkers( markers, duration )
		};
	};

	return {
		start,
		stop,
		seek: ( time: number ) => {
			if ( !isExporting ) replay?.player.seek( time );
		},
		play: ( direction: -1 | 0 | 1, speed: number ) => {
			if ( isExporting ) return;
			if ( replay ) replay.player.play( direction, speed );
			else onChange();
		},
		leave,
		state,
		exportPart,
		exportSnapshot,
		setRecordsCanvas: ( on: boolean ) => {
			recordsCanvas = on;
			onChange();
		},
		isReplaying: () => phase === "replay",
		isGhost: ( animation: Animation ) => replay?.player.isGhost( animation ) ?? false
	};
};
