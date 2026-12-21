import type { FrameClient } from "../../../core/frames/frameClient";
import { askFrame, commandFrames, withTimeout } from "../../../core/frames/frameClient";
import { isOwnHost } from "../../../core/frames/shadowRoots";
import { createPageStyles } from "../../../core/styles/pageStyles";
import type { FrameRecording, FrameState } from "../../../shared/frames/frames";
import type { FrameReplayAction, RecordingState, RecordingSummary } from "../../../shared/motion/motion";
import type { FrameRecordingPart, FrameRecordingSnapshot } from "../../../shared/motion/recording";
import { createPartReader } from "../../../shared/motion/recording";
import type { createPlayback } from "../playback";
import { createRecorder } from "./recorder";

export type FrameReplica = ReturnType<typeof createFrameReplica>;

type ReplicaOptions = {
	playback: ReturnType<typeof createPlayback>;
	onChange: () => void;
};

type LinkOptions = {
	frames: FrameClient;
	recording: () => RecordingState;
	shareWithFrames: ( change: Partial<FrameState> ) => void;
	onSummaries: () => void;
};

const syncEveryMs = 500;
const driftToleranceMs = 30;
const summaryTimeoutMs = 1500;
const hiddenStyleName = "replayBeforeStart";
const hiddenCss = "html { visibility: hidden !important; }";

export const epochNow = () => performance.timeOrigin + performance.now();

const epochOf = ( time: number ) => performance.timeOrigin + time;

const expectedPosition = ( { position, direction, speed, at }: FrameReplayAction ) =>
	position + ( epochNow() - at ) * speed * direction;

export const createFrameReplica = ( { playback, onChange }: ReplicaOptions ) => {
	const styles = createPageStyles();
	let applied: FrameRecording["phase"] = "idle";
	let offset = 0;
	const recorder = createRecorder( {
		isOurs: ( node ) => {
			const element = node instanceof Element ? node : node.parentElement;
			return element !== null && isOwnHost( element );
		},
		freeze: async () => {},
		ownMedia: ( media, owned ) => playback.setReplayOwned( media, owned ),
		onChange
	} );

	const exportedParts = createPartReader( async () => {
		const snapshot = await recorder.exportSnapshot();
		if ( !snapshot ) return null;
		const exported: FrameRecordingSnapshot = { ...snapshot, offset };
		return { text: JSON.stringify( exported ), meta: null };
	} );

	const exportPart = async ( part: number ): Promise<FrameRecordingPart | null> => {
		const read = recorder.isReplaying() ? await exportedParts.read( part ) : null;
		return read ? { text: read.text, parts: read.parts } : null;
	};

	const showBeforeStart = ( isBeforeStart: boolean ) => {
		if ( isBeforeStart ) styles.set( hiddenStyleName, hiddenCss );
		else styles.remove( hiddenStyleName );
	};

	const start = ( { startedAt, recordsCanvas }: FrameRecording ) => {
		recorder.setRecordsCanvas( recordsCanvas );
		recorder.start();
		offset = epochOf( recorder.state().startedAt ) - startedAt;
	};

	const leave = () => {
		showBeforeStart( false );
		exportedParts.reset();
		recorder.leave();
	};

	const apply = ( next: FrameRecording ) => {
		if ( next.phase === applied ) return;
		const previous = applied;
		applied = next.phase;
		if ( next.phase === "recording" ) {
			if ( previous === "replay" ) leave();
			start( next );
		}
		if ( next.phase === "replay" && previous === "recording" ) void recorder.stop();
		if ( next.phase === "idle" ) {
			if ( previous === "recording" ) void recorder.stop().then( leave );
			else leave();
		}
	};

	const replay = ( action: FrameReplayAction ) => {
		if ( !recorder.isReplaying() ) return;
		const target = expectedPosition( action ) - offset;
		const { position, direction, speed } = recorder.state();
		showBeforeStart( target < 0 );
		const isOnTrack = direction === action.direction
			&& speed === action.speed
			&& Math.abs( position - target ) <= driftToleranceMs;
		if ( isOnTrack ) return;
		recorder.seek( Math.max( target, 0 ) );
		recorder.play( action.direction, action.speed );
	};

	const summary = (): RecordingSummary | null => {
		if ( !recorder.isReplaying() ) return null;
		const { changes, markers } = recorder.state();
		return {
			offset,
			changes,
			markers: markers.map( ( marker ) => ( { ...marker, time: marker.time + offset } ) )
		};
	};

	const stop = () => {
		applied = "idle";
		leave();
	};

	return { apply, replay, summary, stop, exportPart, isGhost: recorder.isGhost };
};

export const createFrameReplayLink = (
	{ frames, recording, shareWithFrames, onSummaries }: LinkOptions
) => {
	let sharedPhase: FrameRecording["phase"] = "idle";
	let syncTimer: ReturnType<typeof setInterval> | null = null;
	let summaries: RecordingSummary[] = [];
	let summaryRequest = 0;

	const actionNow = (): FrameReplayAction => {
		const { position, direction, speed } = recording();
		return { position, direction, speed, at: epochNow() };
	};

	const sendReplay = () => commandFrames( { kind: "replay", action: actionNow() } );

	const stopSync = () => {
		if ( syncTimer !== null ) clearInterval( syncTimer );
		syncTimer = null;
	};

	const syncWhilePlaying = () => {
		sendReplay();
		if ( recording().phase !== "replay" || recording().direction === 0 ) stopSync();
	};

	const collectSummaries = async () => {
		const request = ++summaryRequest;
		const known = await frames.allFrames();
		const answers = await Promise.all(
			known.map( ( frame ) =>
				withTimeout(
					askFrame<"recordingSummary">( frame.token, { kind: "recordingSummary" } ),
					summaryTimeoutMs
				)
			)
		);
		if ( request !== summaryRequest ) return;
		summaries = answers.flatMap( ( answer ) => ( answer ? [ answer ] : [] ) );
		onSummaries();
	};

	const share = ( { phase, startedAt, recordsCanvas }: RecordingState ) => {
		if ( phase === sharedPhase ) return;
		sharedPhase = phase;
		shareWithFrames( { recording: { phase, startedAt: epochOf( startedAt ), recordsCanvas } } );
		summaryRequest++;
		summaries = [];
		stopSync();
		if ( phase === "replay" ) void collectSummaries();
	};

	const played = () => {
		stopSync();
		sendReplay();
		if ( recording().direction !== 0 ) syncTimer = setInterval( syncWhilePlaying, syncEveryMs );
	};

	const withFrames = ( state: RecordingState ): RecordingState =>
		summaries.length === 0 ? state : {
			...state,
			changes: state.changes
				+ summaries.reduce( ( sum, summary ) => sum + summary.changes, 0 ),
			markers: [
				...state.markers,
				...summaries.flatMap( ( summary ) =>
					summary.markers.filter( ( marker ) =>
						marker.time >= 0 && marker.time <= state.duration
					)
				)
			]
				.sort( ( first, second ) => first.time - second.time )
		};

	return { share, seeked: sendReplay, played, withFrames, stop: stopSync };
};
