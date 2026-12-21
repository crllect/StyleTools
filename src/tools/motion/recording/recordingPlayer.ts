import type { ReplayState } from "../../../shared/motion/motion";
import { createCanvasPlayer } from "./canvasFrames";
import type { Change, FieldElement, RecordingData, ScrollSample } from "./recordingData";
import { animationKeyOf, animationSourceOf, isCssTransition, isOnDocumentTimeline } from "./recordingData";
import { bucketMarkers, latestAt, sameElements, valueAt } from "./recordingTracks";
import { createReplayGhosts } from "./replayGhosts";

export type ReplayPins = {
	show: ( hover: Element[], focus: Element | null ) => void;
	clear: () => void;
};

export type PlayerHost = {
	animations: () => Animation[];
	idOf: ( target: object ) => number;
	pins: ReplayPins;
	scrollWindow: ( x: number, y: number ) => void;
	holdsMotion: boolean;
	drawsCanvases: boolean;
	ownMedia: ( media: HTMLMediaElement, owned: boolean ) => void;
	onChange: () => void;
};

export type Player = ReturnType<typeof createPlayer>;

const mediaDriftSeconds = 0.2;

const undo = ( change: Change ) => {
	if ( change.kind === "attribute" ) {
		setAttributeValue( change.target, change.name, change.namespace, change.before );
	} else if ( change.kind === "text" ) {
		change.target.data = change.before;
	} else {
		for ( const node of change.added ) node.parentNode?.removeChild( node );
		for ( const node of change.removed ) {
			change.target.insertBefore(
				node,
				change.next?.parentNode === change.target ? change.next : null
			);
		}
	}
};

const redo = ( change: Change ) => {
	if ( change.kind === "attribute" ) {
		setAttributeValue( change.target, change.name, change.namespace, change.after );
	} else if ( change.kind === "text" ) {
		change.target.data = change.after;
	} else {
		for ( const node of change.removed ) node.parentNode?.removeChild( node );
		for ( const node of change.added ) {
			change.target.insertBefore(
				node,
				change.next?.parentNode === change.target ? change.next : null
			);
		}
	}
};

const setAttributeValue = (
	element: Element,
	name: string,
	namespace: string | null,
	value: string | null
) => {
	if ( value === null ) element.removeAttributeNS( namespace, name );
	else if ( namespace === null ) element.setAttribute( name, value );
	else element.setAttributeNS( namespace, name, value );
};

const scrollAt = ( track: ScrollSample[], time: number ) =>
	latestAt( track, time ) ?? track[0] ?? null;

const startScroll: ScrollSample = { time: 0, x: 0, y: 0 };

const elementScrollAt = ( track: ScrollSample[], time: number ) =>
	latestAt( track, time ) ?? startScroll;

type SavedVisibility = { value: string; priority: string };

const readVisibility = ( element: HTMLElement ): SavedVisibility => ( {
	value: element.style.getPropertyValue( "visibility" ),
	priority: element.style.getPropertyPriority( "visibility" )
} );

const writeVisibility = ( element: HTMLElement, { value, priority }: SavedVisibility ) => {
	if ( value === "" ) element.style.removeProperty( "visibility" );
	else element.style.setProperty( "visibility", value, priority );
};

export const createPlayer = (
	data: RecordingData,
	host: PlayerHost,
	startsAt: "start" | "end"
) => {
	const ghosts = createReplayGhosts( data.ghostSpans );
	const canvases = createCanvasPlayer( data.canvasFrames, host.drawsCanvases );
	let position = startsAt === "end" ? data.duration : 0;
	let applied = startsAt === "end" ? data.changes.length : 0;
	let direction: -1 | 0 | 1 = 0;
	let speed = 1;
	let pinned: { hover: Element[]; focus: Element | null } = { hover: [], focus: null };
	let appliedWindowScroll: ScrollSample | null = null;
	const appliedElementScroll = new Map<Element, ScrollSample>();
	let playFrame: number | null = null;
	let lastPlayAt = 0;
	const imageVisibility = new Map<HTMLImageElement, SavedVisibility>();
	let hiddenImages = new Set<HTMLImageElement>();

	const keyOf = ( animation: Animation ) => {
		const source = animationSourceOf( animation );
		return animationKeyOf(
			source,
			source.owner ? host.idOf( source.owner ) : 0,
			host.idOf( animation )
		);
	};

	const syncMedia = ( media: HTMLMediaElement, target: number, wasPlaying: boolean ) => {
		host.ownMedia( media, true );
		const playsNatively = direction === 1 && wasPlaying;
		if ( playsNatively ) {
			const rate = Math.min( Math.max( speed, 0.0625 ), 16 );
			if ( media.playbackRate !== rate ) media.playbackRate = rate;
			if ( media.paused ) void media.play().catch( () => {} );
			if ( Math.abs( media.currentTime - target ) > mediaDriftSeconds ) {
				media.currentTime = target;
			}
			return;
		}
		if ( !media.paused ) media.pause();
		if ( Math.abs( media.currentTime - target ) > 0.001 ) media.currentTime = target;
	};

	const applyInteractionState = () => {
		const hover = ( latestAt( data.hover, position )?.elements ?? [] ).filter( ( element ) =>
			element.isConnected
		);
		const focus = latestAt( data.focus, position )?.element ?? null;
		if ( !sameElements( hover, pinned.hover ) || focus !== pinned.focus ) {
			host.pins.show( hover, focus?.isConnected ? focus : null );
			pinned = { hover, focus };
			forgetAnimations();
		}
		const latestValues = new Map<FieldElement, string>();
		for ( const sample of data.values ) {
			if ( sample.time <= position ) latestValues.set( sample.element, sample.value );
		}
		for ( const [ element, value ] of latestValues ) {
			if ( element.value !== value ) element.value = value;
		}
	};

	const recordedTimeOf = ( key: string ) =>
		valueAt( data.animationTracks.get( key ) ?? [], position )?.value ?? null;

	const rememberImage = ( element: HTMLImageElement ) => {
		const known = imageVisibility.get( element );
		if ( known ) return known;
		const saved = readVisibility( element );
		imageVisibility.set( element, saved );
		return saved;
	};

	const applyImages = () => {
		const nextHidden = new Set<HTMLImageElement>();
		for ( const { time, element } of data.images ) {
			const saved = rememberImage( element );
			if ( time > position ) {
				nextHidden.add( element );
				element.style.setProperty( "visibility", "hidden", "important" );
			} else if ( hiddenImages.has( element ) ) {
				writeVisibility( element, saved );
			}
		}
		for ( const element of hiddenImages ) {
			if ( nextHidden.has( element ) ) continue;
			const saved = imageVisibility.get( element );
			if ( saved ) writeVisibility( element, saved );
		}
		hiddenImages = nextHidden;
	};

	const restoreImages = () => {
		for ( const [ element, saved ] of imageVisibility ) writeVisibility( element, saved );
		hiddenImages = new Set();
	};

	const animationRefreshMs = 1000;
	let animationsAt = -Infinity;
	let knownAnimations: Animation[] = [];
	const animationsNow = () => {
		const at = performance.now();
		if ( animationsAt < 0 || at - animationsAt >= animationRefreshMs ) {
			animationsAt = at;
			knownAnimations = host.animations();
		}
		return knownAnimations;
	};
	const forgetAnimations = () => {
		animationsAt = -Infinity;
	};

	const applyAnimations = () => {
		const liveKeys = new Set<string>();
		const pending: [ Animation, number ][] = [];
		for ( const animation of animationsNow() ) {
			if ( ghosts.isGhost( animation ) || !isOnDocumentTimeline( animation ) ) continue;
			const key = keyOf( animation );
			const isReplacedTransition = isCssTransition( animation )
				&& !ghosts.isRecordedAt( key, animation, position );
			const time = recordedTimeOf( key );
			if ( isReplacedTransition || time === null ) {
				animation.cancel();
				continue;
			}
			if ( host.holdsMotion && animation.playState !== "paused" ) animation.pause();
			pending.push( [ animation, time ] );
			liveKeys.add( key );
		}
		for ( const [ animation, time ] of pending ) animation.currentTime = time;
		ghosts.show( position, liveKeys, recordedTimeOf );
	};

	const applyChanges = () => {
		let changed = false;
		while ( applied > 0 && ( data.changes[applied - 1]?.time ?? 0 ) > position ) {
			const change = data.changes[--applied];
			if ( change ) {
				undo( change );
				changed = true;
			}
		}
		while (
			applied < data.changes.length && ( data.changes[applied]?.time ?? Infinity ) <= position
		) {
			const change = data.changes[applied++];
			if ( change ) {
				redo( change );
				changed = true;
			}
		}
		if ( changed ) forgetAnimations();
	};

	const applyTimelines = () => {
		for ( const [ svg, track ] of data.svgTracks ) {
			const sample = valueAt( track, position );
			if ( typeof sample?.value !== "number" ) continue;
			if ( host.holdsMotion && !svg.animationsPaused() ) svg.pauseAnimations();
			svg.setCurrentTime( sample.value / 1000 );
		}
		for ( const [ media, track ] of data.mediaTracks ) {
			const sample = valueAt( track, position );
			if ( sample?.value !== null && sample?.value !== undefined ) {
				syncMedia( media, sample.value / 1000, sample.isRunning );
			}
		}
	};

	const applyScroll = () => {
		const scroll = scrollAt( data.windowScroll, position );
		if ( scroll && scroll !== appliedWindowScroll ) {
			appliedWindowScroll = scroll;
			host.scrollWindow( scroll.x, scroll.y );
		}
		for ( const [ element, track ] of data.elementScroll ) {
			const sample = elementScrollAt( track, position );
			if ( sample !== appliedElementScroll.get( element ) ) {
				appliedElementScroll.set( element, sample );
				element.scrollTo( { left: sample.x, top: sample.y, behavior: "instant" } );
			}
		}
	};

	const seek = ( time: number ) => {
		position = Math.min( Math.max( time, 0 ), data.duration );
		applyChanges();
		applyImages();
		applyInteractionState();
		applyAnimations();
		applyTimelines();
		applyScroll();
		canvases.show( position );
		host.onChange();
	};

	const stopPlaying = () => {
		direction = 0;
		for ( const media of data.mediaTracks.keys() ) {
			if ( !media.paused ) media.pause();
		}
		if ( playFrame !== null ) cancelAnimationFrame( playFrame );
		playFrame = null;
	};

	const playStep = () => {
		const at = performance.now();
		const next = position + ( at - lastPlayAt ) * speed * direction;
		lastPlayAt = at;
		seek( next );
		if (
			( direction > 0 && position >= data.duration ) || ( direction < 0 && position <= 0 )
		) {
			stopPlaying();
			host.onChange();
			return;
		}
		playFrame = requestAnimationFrame( playStep );
	};

	const play = ( nextDirection: -1 | 0 | 1, nextSpeed: number ) => {
		stopPlaying();
		speed = nextSpeed;
		if ( nextDirection !== 0 ) {
			direction = nextDirection;
			lastPlayAt = performance.now();
			playFrame = requestAnimationFrame( playStep );
		}
		host.onChange();
	};

	const stop = () => {
		stopPlaying();
		ghosts.removeAll();
		canvases.restore();
		restoreImages();
		host.pins.clear();
		pinned = { hover: [], focus: null };
		appliedWindowScroll = null;
		appliedElementScroll.clear();
	};

	const finish = () => {
		stopPlaying();
		seek( data.duration );
		stop();
		for ( const animation of host.animations() ) {
			if ( data.endRunning.get( keyOf( animation ) ) && animation.playState === "paused" ) {
				animation.play();
			}
		}
		for ( const media of data.mediaTracks.keys() ) host.ownMedia( media, false );
		for ( const [ element, value ] of data.endValues ) element.value = value;
	};

	const state = (): ReplayState => ( {
		duration: data.duration,
		position,
		direction,
		speed,
		changes: data.changes.length,
		markers: bucketMarkers( data.markers, data.duration )
	} );

	return {
		seek,
		play,
		stop,
		finish,
		state,
		position: () => position,
		restoreCanvases: canvases.restore,
		restoreImages,
		isGhost: ghosts.isGhost
	};
};
