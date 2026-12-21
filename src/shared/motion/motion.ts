import { isRecord } from "../persistenceProtocol";
import { isFiniteNumber, isOneOf, isShortText } from "../validate";

export const motionRowKinds = [
	"CSS animation",
	"CSS transition",
	"Web Animation",
	"Video",
	"Audio",
	"SVG animation",
	"Script"
] as const;

export type MotionRowKind = typeof motionRowKinds[number];

export type MotionRowFrame = { token: string; label: string };

export type MotionRow = {
	id: number;
	frame: MotionRowFrame | null;
	kind: MotionRowKind;
	name: string;
	rawName: string;
	target: string;
	delay: number;
	duration: number;
	iterations: number | null;
	currentTime: number;
	progress: number;
	canScrub: boolean;
	members: number;
};

export type MotionDetail = {
	id: number;
	name: string;
	easing: string;
	keyframes: string;
	easingSamples: number[];
};

export type RecordingState = {
	phase: "idle" | "recording" | "replay";
	startedAt: number;
	duration: number;
	position: number;
	direction: -1 | 0 | 1;
	speed: number;
	recordsCanvas: boolean;
	changes: number;
	markers: { time: number; kind: string }[];
};

export type ReplayState = Pick<
	RecordingState,
	"duration" | "position" | "direction" | "speed" | "changes" | "markers"
>;

export type MotionSnapshot = {
	rate: number;
	timer: boolean;
	paused: boolean;
	scripted: boolean;
	scaleDates: boolean;
	scrubOffset: number;
	rows: MotionRow[];
	selectedId: number | null;
	selectedFrame: string | null;
	detail: MotionDetail | null;
	recording: RecordingState;
};

export type MotionAction =
	| { kind: "rate"; rate: number }
	| { kind: "timer"; enabled: boolean }
	| { kind: "pause"; paused: boolean }
	| { kind: "step"; milliseconds: number }
	| { kind: "scrubAll"; offset: number }
	| { kind: "scrub"; id: number; frame: string | null; progress: number }
	| { kind: "scrubEnd" }
	| { kind: "select"; id: number | null; frame: string | null }
	| { kind: "hover"; id: number | null; frame: string | null }
	| { kind: "scripted"; enabled: boolean }
	| { kind: "scaleDates"; enabled: boolean }
	| { kind: "record"; on: boolean }
	| { kind: "recordCanvas"; on: boolean }
	| { kind: "replaySeek"; time: number }
	| { kind: "replayPlay"; direction: -1 | 0 | 1; speed: number }
	| { kind: "replayLeave" };

export const motionRates = [ 0.1, 0.25, 0.5, 1, 2 ];
export const slowestRate = 0.05;
export const fastestRate = 4;
export const rateSliderSteps = 1000;

export const rateFromSlider = ( position: number ) =>
	Math.round(
		Math.exp(
			Math.log( slowestRate )
				+ ( position / rateSliderSteps ) * Math.log( fastestRate / slowestRate )
		) * 100
	) / 100;

export const sliderFromRate = ( rate: number ) =>
	Math.round(
		( Math.log( rate / slowestRate ) / Math.log( fastestRate / slowestRate ) ) * rateSliderSteps
	);
export const frameMs = 1000 / 60;
export const scrubRangeMs = 2000;
const maxStepMs = 10_000;

const isBetween = ( value: unknown, low: number, high: number ): value is number =>
	isFiniteNumber( value ) && value >= low && value <= high;

const isFrameToken = ( value: unknown ) => value === null || isShortText( value );

export const isMotionAction = ( value: unknown ): value is MotionAction => {
	if ( !isRecord( value ) ) return false;
	switch ( value.kind ) {
		case "rate":
			return isBetween( value.rate, slowestRate, fastestRate );
		case "timer":
			return typeof value.enabled === "boolean";
		case "pause":
			return typeof value.paused === "boolean";
		case "step":
			return isBetween( value.milliseconds, -maxStepMs, maxStepMs );
		case "scrubAll":
			return isBetween( value.offset, -scrubRangeMs, scrubRangeMs );
		case "scrub":
			return isFiniteNumber( value.id )
				&& isFrameToken( value.frame )
				&& isBetween( value.progress, 0, 1 );
		case "select":
		case "hover":
			return ( value.id === null || isFiniteNumber( value.id ) )
				&& isFrameToken( value.frame );
		case "scripted":
		case "scaleDates":
			return typeof value.enabled === "boolean";
		case "replayLeave":
		case "scrubEnd":
			return true;
		case "record":
		case "recordCanvas":
			return typeof value.on === "boolean";
		case "replaySeek":
			return isFiniteNumber( value.time ) && value.time >= 0;
		case "replayPlay":
			return [ -1, 0, 1 ].includes( value.direction as number )
				&& isBetween( value.speed, slowestRate, fastestRate );
		default:
			return false;
	}
};

export type FrameMotionAction =
	| { kind: "step"; milliseconds: number }
	| { kind: "scrubAll"; offset: number }
	| { kind: "scrubEnd" }
	| { kind: "scrubReset" };

export const isFrameMotionAction = ( value: unknown ): value is FrameMotionAction => {
	if ( !isRecord( value ) ) return false;
	if ( value.kind === "step" ) return isBetween( value.milliseconds, -maxStepMs, maxStepMs );
	if ( value.kind === "scrubAll" ) return isBetween( value.offset, -scrubRangeMs, scrubRangeMs );
	return value.kind === "scrubEnd" || value.kind === "scrubReset";
};

const maxMotionText = 2000;
const maxEasingSamples = 512;
const maxKeyframesLength = 100_000;

const isMotionText = ( value: unknown ): value is string =>
	typeof value === "string" && value.length <= maxMotionText;

export const isFrameMotionRow = ( value: unknown ): value is MotionRow =>
	isRecord( value )
	&& Number.isSafeInteger( value.id )
	&& value.frame === null
	&& isOneOf( motionRowKinds, value.kind )
	&& [ value.name, value.rawName, value.target ].every( isMotionText )
	&& [ value.delay, value.duration, value.currentTime, value.progress ].every( isFiniteNumber )
	&& ( value.iterations === null || isFiniteNumber( value.iterations ) )
	&& typeof value.canScrub === "boolean"
	&& Number.isSafeInteger( value.members );

export const isMotionDetail = ( value: unknown ): value is MotionDetail =>
	isRecord( value )
	&& Number.isSafeInteger( value.id )
	&& isMotionText( value.name )
	&& isMotionText( value.easing )
	&& typeof value.keyframes === "string"
	&& value.keyframes.length <= maxKeyframesLength
	&& Array.isArray( value.easingSamples )
	&& value.easingSamples.length <= maxEasingSamples
	&& value.easingSamples.every( isFiniteNumber );

export type FrameReplayAction = {
	position: number;
	direction: -1 | 0 | 1;
	speed: number;
	at: number;
};

export const isFrameReplayAction = ( value: unknown ): value is FrameReplayAction =>
	isRecord( value )
	&& isFiniteNumber( value.position )
	&& value.position >= 0
	&& [ -1, 0, 1 ].includes( value.direction as number )
	&& isBetween( value.speed, slowestRate, fastestRate )
	&& isFiniteNumber( value.at );

export type RecordingSummary = {
	offset: number;
	changes: number;
	markers: { time: number; kind: string }[];
};

const maxSummaryMarkers = 400;

export const isRecordingSummary = ( value: unknown ): value is RecordingSummary =>
	isRecord( value )
	&& isFiniteNumber( value.offset )
	&& Number.isSafeInteger( value.changes )
	&& Array.isArray( value.markers )
	&& value.markers.length <= maxSummaryMarkers
	&& value.markers.every( ( marker ) =>
		isRecord( marker ) && isFiniteNumber( marker.time ) && isShortText( marker.kind )
	);
