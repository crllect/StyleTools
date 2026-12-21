import type { FrameClient } from "../../core/frames/frameClient";
import { drawElementHighlight, drawRectHighlight } from "../../core/overlay/elementHighlight";
import type { Overlay } from "../../core/overlay/overlay";
import { overlayColors } from "../../core/overlay/overlayDrawing";
import { forgetScopes } from "../../core/page/pageMotion";
import type { FrameState } from "../../shared/frames/frames";
import type { FrameMotionAction, MotionAction, MotionRow, MotionSnapshot } from "../../shared/motion/motion";
import type { MotionState } from "../../shared/motion/timeScaleProtocol";
import type { NodeRef } from "../../shared/properties";
import type { MarkedBox } from "./frameMotion";
import { createFrameMotion } from "./frameMotion";
import { createJsTime } from "./jsTime";
import type { Moving } from "./motionTarget";
import { createMotionTarget, elementsOf } from "./motionTarget";
import { createPlayback } from "./playback";
import { createFrameReplayLink } from "./recording/frameRecording";
import { createRecorder } from "./recording/recorder";

type MotionEngineOptions = {
	initial: MotionState;
	wasHookedEarly: boolean;
	overlay: Overlay;
	frames: FrameClient;
	isOurs: ( element: Element ) => boolean;
	shareWithFrames: ( change: Partial<FrameState> ) => void;
	onPauseRequest: ( paused: boolean ) => Promise<void>;
	selection: () => Element | null;
	selectedNode: () => NodeRef | null;
};

export type MotionEngine = ReturnType<typeof createMotionEngine>;

const layerName = "motion";
const hoverLayerName = "motion-hover";
const maxAllRows = 200;

export const createMotionEngine = (
	{
		initial,
		wasHookedEarly,
		overlay,
		frames,
		isOurs,
		shareWithFrames,
		onPauseRequest,
		selection,
		selectedNode
	}: MotionEngineOptions
) => {
	const playback = createPlayback();
	const jsTime = createJsTime( initial, wasHookedEarly );
	const listeners = new Set<() => void>();
	let rate = initial.rate;
	let timer = initial.timer;
	let frozen = false;
	let framesHaveScrubBase = false;
	let selected: Moving | null = null;
	let hovered: Moving | null = null;
	let trackingFrame: number | null = null;

	const notify = () => listeners.forEach( ( listener ) => listener() );
	const recorder = createRecorder( {
		isOurs: ( node ) => {
			const element = node instanceof Element ? node : node.parentElement;
			return element !== null && isOurs( element );
		},
		freeze: ( frozenNow ) => onPauseRequest( frozenNow ),
		ownMedia: ( media, owned ) => playback.setReplayOwned( media, owned ),
		onChange: () => {
			replayLink.share( recorder.state() );
			notify();
		}
	} );
	const replayLink = createFrameReplayLink( {
		frames,
		recording: () => recorder.state(),
		shareWithFrames,
		onSummaries: notify
	} );
	const target = createMotionTarget( {
		playback,
		jsTime,
		isOurs,
		isFrozen: () => frozen,
		isGhost: ( animation ) => recorder.isGhost( animation )
	} );
	const frameMotion = createFrameMotion( {
		frames,
		selectedNode,
		onChange: () => {
			trackHighlights();
			overlay.requestDraw();
			notify();
		}
	} );

	const commandFrames = ( action: FrameMotionAction ) => frameMotion.command( action );

	const resetFrameScrubBases = () => {
		if ( !framesHaveScrubBase ) return;
		framesHaveScrubBase = false;
		commandFrames( { kind: "scrubReset" } );
	};

	const effectiveRate = () => {
		if ( frozen ) return 0;
		return timer ? rate : 1;
	};

	const state = (): MotionState => ( { rate, timer, ...jsTime.getState() } );

	const apply = () => {
		const effective = effectiveRate();
		playback.setRate( effective );
		jsTime.setRate( effective );
		shareWithFrames( { motion: { ...state(), rate: effective } } );
		notify();
	};

	const setRate = ( next: number ) => {
		rate = next;
		timer = true;
		apply();
	};

	const setTimer = ( enabled: boolean ) => {
		timer = enabled;
		apply();
	};

	const setFrozen = ( next: boolean ) => {
		if ( !next && recorder.isReplaying() ) {
			recorder.leave();
			return;
		}
		if ( next === frozen ) return;
		frozen = next;
		forgetScopes();
		playback.forgetLists();
		if ( !frozen ) {
			target.resetScrub();
			target.releaseHeld();
			framesHaveScrubBase = false;
		}
		apply();
	};

	const holdStill = () => {
		if ( !frozen ) void onPauseRequest( true );
	};

	const step = ( milliseconds: number ) => {
		holdStill();
		target.step( milliseconds );
		framesHaveScrubBase = false;
		commandFrames( { kind: "step", milliseconds } );
		notify();
	};

	const scrubAll = ( offset: number ) => {
		holdStill();
		target.scrubAll( offset );
		framesHaveScrubBase = true;
		commandFrames( { kind: "scrubAll", offset } );
		notify();
	};

	const endScrub = () => {
		target.endScrub();
		commandFrames( { kind: "scrubEnd" } );
		notify();
	};

	const scrub = ( id: number, frame: string | null, progress: number ) => {
		resetFrameScrubBases();
		if ( frame === null ) {
			if ( target.scrub( id, progress ) ) notify();
			return;
		}
		target.endScrub();
		target.resetScrub();
		frameMotion.scrub( frame, id, progress );
		notify();
	};

	const drawSelected = ( context: CanvasRenderingContext2D ) => {
		context.strokeStyle = overlayColors.accent;
		context.lineWidth = 2;
		context.setLineDash( [ 6, 3 ] );
		const rects = [
			...( selected ? elementsOf( selected ) : [] )
				.filter( ( element ) => element.isConnected )
				.map( ( element ) => element.getBoundingClientRect() ),
			...frameMotion.selected.boxes().map( ( { rect } ) => rect )
		];
		for ( const { left, top, width, height } of rects ) {
			context.strokeRect( left, top, width, height );
		}
		context.setLineDash( [] );
	};

	const drawHovered = ( context: CanvasRenderingContext2D ) => {
		for ( const element of hovered ? elementsOf( hovered ) : [] ) {
			if ( element.isConnected ) drawElementHighlight( context, element );
		}
		frameMotion.hovered.boxes().forEach( ( { rect, label }: MarkedBox ) =>
			drawRectHighlight( context, rect, label )
		);
	};

	const isMarking = () =>
		selected !== null
		|| hovered !== null
		|| frameMotion.selected.isSet()
		|| frameMotion.hovered.isSet();

	const showLayers = () => {
		if ( selected || frameMotion.selected.isSet() ) overlay.setLayer( layerName, drawSelected );
		else overlay.removeLayer( layerName );
		if ( hovered || frameMotion.hovered.isSet() ) {
			overlay.setLayer( hoverLayerName, drawHovered );
		} else overlay.removeLayer( hoverLayerName );
	};

	const trackHighlights = () => {
		showLayers();
		if ( trackingFrame !== null ) return;
		const keepDrawing = () => {
			if ( !isMarking() ) {
				trackingFrame = null;
				return;
			}
			overlay.requestDraw();
			trackingFrame = requestAnimationFrame( keepDrawing );
		};
		trackingFrame = requestAnimationFrame( keepDrawing );
	};

	const movingFor = ( id: number | null, frame: string | null ) =>
		id === null || frame !== null ? null : target.movingById( id );

	const select = ( id: number | null, frame: string | null ) => {
		selected = movingFor( id, frame );
		void frameMotion.selected.set( frame, frame === null ? null : id );
		trackHighlights();
		notify();
	};

	const hover = ( id: number | null, frame: string | null ) => {
		hovered = movingFor( id, frame );
		void frameMotion.hovered.set( frame, frame === null ? null : id );
		trackHighlights();
		overlay.requestDraw();
	};

	const localRows = ( scope: "page" | "selection" ): MotionRow[] => {
		const within = scope === "selection" ? selection() : null;
		return scope === "selection" && !within ? [] : target.rows( within );
	};

	const snapshot = async ( scope: "page" | "selection" = "page" ): Promise<MotionSnapshot> => {
		const frameRows = await frameMotion.rows( scope );
		const selectedFrame = frameMotion.selected.frame();
		return {
			...jsTime.getState(),
			rate,
			timer,
			paused: frozen,
			scrubOffset: target.scrubOffset(),
			rows: [ ...localRows( scope ), ...frameRows ].slice( 0, maxAllRows ),
			selectedId: selectedFrame === null
				? selected ? target.movingIdOf( selected ) : null
				: frameMotion.selected.id(),
			selectedFrame,
			detail: selectedFrame === null
				? target.detailOf( selected )
				: frameMotion.selected.detail(),
			recording: replayLink.withFrames( recorder.state() )
		};
	};

	const run = ( action: MotionAction ) => {
		if ( action.kind === "rate" ) setRate( action.rate );
		if ( action.kind === "timer" ) setTimer( action.enabled );
		if ( action.kind === "pause" ) void onPauseRequest( action.paused );
		if ( action.kind === "step" ) step( action.milliseconds );
		if ( action.kind === "scrubAll" ) scrubAll( action.offset );
		if ( action.kind === "scrub" ) scrub( action.id, action.frame, action.progress );
		if ( action.kind === "scrubEnd" ) endScrub();
		if ( action.kind === "select" ) select( action.id, action.frame );
		if ( action.kind === "hover" ) hover( action.id, action.frame );
		if ( action.kind === "record" ) {
			if ( action.on ) recorder.start();
			else void recorder.stop();
		}
		if ( action.kind === "recordCanvas" ) recorder.setRecordsCanvas( action.on );
		if ( action.kind === "replaySeek" ) {
			recorder.seek( action.time );
			replayLink.seeked();
		}
		if ( action.kind === "replayPlay" ) {
			recorder.play( action.direction, action.speed );
			replayLink.played();
		}
		if ( action.kind === "replayLeave" ) recorder.leave();
		if ( action.kind === "scripted" ) {
			jsTime.setEnabled( action.enabled );
			apply();
		}
		if ( action.kind === "scaleDates" ) {
			jsTime.setScaleDates( action.enabled );
			apply();
		}
	};

	const reset = () => {
		endScrub();
		target.releaseHeld();
		target.resetScrub();
		resetFrameScrubBases();
		rate = 1;
		timer = false;
		jsTime.restore();
		apply();
	};

	if ( effectiveRate() !== 1 ) apply();

	return {
		run,
		setRate,
		setTimer,
		setFrozen,
		step,
		reset,
		state,
		snapshot,
		idOf: target.idOf,
		isFrozen: () => frozen,
		hasTimer: () => timer,
		getRate: () => rate,
		countMedia: playback.countMedia,
		recordingPart: recorder.exportPart,
		stopWatching: target.stop,
		onChange: ( listener: () => void ) => {
			listeners.add( listener );
			return () => listeners.delete( listener );
		}
	};
};
