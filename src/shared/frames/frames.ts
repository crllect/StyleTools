import type { BoxModel } from "../../core/elements/boxModel";
import type { BoxQuads } from "../../core/elements/transforms";
import type { Affine } from "../../core/frames/affine";
import type { Direction } from "../../core/input/walk";
import { directions } from "../../core/input/walk";
import type { Point } from "../../core/overlay/geometry";
import type { ComponentCapture } from "../capture/components";
import type { ColorScheme } from "../color/colorScheme";
import type { ToolMode } from "../layer";
import type { TracedCall } from "../motion/motionSources";
import type { MotionState } from "../motion/timeScaleProtocol";
import { defaultMotionState } from "../motion/timeScaleProtocol";
import { isRecord } from "../persistenceProtocol";
import type { ElementProperties } from "../properties";
import { hasNumbers, isFiniteNumber, isOneOf, isShortText, isTextList } from "../validate";

export type FrameHit = {
	token: string;
	tag: string;
	label: string;
	selector: string;
	box: BoxModel;
	framePath: string[];
};

export type FrameHitAnswer = { kind: "element"; hit: FrameHit } | {
	kind: "frame";
	token: string;
	offset: Point;
	scale: Point;
	element: FrameHit;
};

export type FrameMove = { kind: "up"; levels: number } | { kind: "walk"; direction: Direction };

export type FrameDescription = { properties: ElementProperties; box: BoxModel };

export type FrameCaptured = { capture: ComponentCapture; calls: TracedCall[] };

export type FrameRect = { left: number; top: number; width: number; height: number };

export type FrameSnap = {
	targets: { rect: FrameRect; kind: string }[];
	hit: { rect: FrameRect; radius: number; emBase: number } | null;
	scroll: { x: number; y: number };
};

export type FrameBox = {
	id: number;
	box: BoxModel;
	quads: BoxQuads | null;
	content: Affine | null;
};

export type FrameBoxUpdate = { boxes: FrameBox[]; scroll: Point };

export const maxWatchedBoxes = 64;

export const frameRecordingPhases = [ "idle", "recording", "replay" ] as const;

export type FrameRecording = {
	phase: typeof frameRecordingPhases[number];
	startedAt: number;
	recordsCanvas: boolean;
};

export const idleFrameRecording: FrameRecording = {
	phase: "idle",
	startedAt: 0,
	recordsCanvas: true
};

export type FrameState = {
	active: boolean;
	restoring: boolean;
	mode: ToolMode;
	motion: MotionState;
	outlined: boolean;
	cssDisabled: boolean;
	frozen: boolean;
	colorScheme: ColorScheme | null;
	recording: FrameRecording;
};

export const idleFrameState: FrameState = {
	active: false,
	restoring: false,
	mode: "none",
	motion: defaultMotionState,
	outlined: false,
	cssDisabled: false,
	frozen: false,
	colorScheme: null,
	recording: idleFrameRecording
};

export const needsFrameAgents = ( state: FrameState ) =>
	state.active
	|| state.restoring
	|| state.outlined
	|| state.cssDisabled
	|| state.frozen
	|| state.colorScheme !== null
	|| state.recording.phase !== "idle"
	|| state.motion.rate !== 1;

export const forwardedKeys = [
	"v",
	"m",
	"c",
	"i",
	"t",
	"p",
	"d",
	" ",
	"z",
	"Alt",
	"Enter",
	"Tab",
	"ArrowUp",
	"ArrowDown",
	"ArrowLeft",
	"ArrowRight"
] as const;

export type ForwardedKey = typeof forwardedKeys[number];

export type KeyPhase = "down" | "up";

export const keyPhases: KeyPhase[] = [ "down", "up" ];

export const frameAnnouncementKey = "styleToolsFrame";
export const frameQuestionKey = "styleToolsWhoAreYou";
export const frameAgentKey = "styleToolsFrameAgent";

export type BootstrapApi = {
	token: string;
	tokenOfFrame: ( frame: Element ) => string | null;
	askFrame: ( frame: Element ) => void;
	askChildFrames: () => void;
	forgetFrame: ( frame: Element ) => void;
};

declare global {
	interface Window {
		styleToolsBootstrap?: BootstrapApi;
	}
}

export const maxFrameDepth = 16;
const toolModes: ToolMode[] = [ "select", "measure", "capture", "pick", "none" ];
const rectKeys = [ "left", "top", "width", "height" ];
const boxKeys = [ "margin", "border", "padding", "content" ];

export const isBoxModel = ( value: unknown ): value is BoxModel =>
	isRecord( value ) && boxKeys.every( ( key ) => hasNumbers( value[key], rectKeys ) );

const isQuad = ( value: unknown ) =>
	Array.isArray( value )
	&& value.length === 4
	&& value.every( ( corner ) => hasNumbers( corner, [ "x", "y" ] ) );

const isBoxQuads = ( value: unknown ): value is BoxQuads =>
	isRecord( value ) && boxKeys.every( ( key ) => isQuad( value[key] ) );

export const isAffine = ( value: unknown ): value is Affine =>
	Array.isArray( value ) && value.length === 6 && value.every( isFiniteNumber );

const isFrameBox = ( value: unknown ): value is FrameBox =>
	isRecord( value )
	&& Number.isSafeInteger( value.id )
	&& Number( value.id ) >= 0
	&& isBoxModel( value.box )
	&& ( value.quads === null || isBoxQuads( value.quads ) )
	&& ( value.content === null || isAffine( value.content ) );

export const isFrameBoxList = ( value: unknown ): value is FrameBox[] =>
	Array.isArray( value ) && value.length <= maxWatchedBoxes && value.every( isFrameBox );

export const isFrameBoxUpdate = ( value: unknown ): value is FrameBoxUpdate =>
	isRecord( value ) && isFrameBoxList( value.boxes ) && hasNumbers( value.scroll, [ "x", "y" ] );

const isFrameHit = ( value: unknown ): value is FrameHit =>
	isRecord( value )
	&& [ value.token, value.tag, value.label, value.selector ].every( isShortText )
	&& isBoxModel( value.box )
	&& isTextList( value.framePath, maxFrameDepth );

export const isFrameHitAnswer = ( value: unknown ): value is FrameHitAnswer => {
	if ( !isRecord( value ) ) return false;
	if ( value.kind === "element" ) return isFrameHit( value.hit );
	return value.kind === "frame"
		&& isShortText( value.token )
		&& hasNumbers( value.offset, [ "x", "y" ] )
		&& hasNumbers( value.scale, [ "x", "y" ] )
		&& isFrameHit( value.element );
};

export const maxSnapPoints = 10;

export const isSnapPoints = ( value: unknown ): value is Point[] =>
	Array.isArray( value )
	&& value.length > 0
	&& value.length <= maxSnapPoints
	&& value.every( ( point ) => hasNumbers( point, [ "x", "y" ] ) );

export const isFrameMove = ( value: unknown ): value is FrameMove =>
	isRecord( value )
	&& ( ( value.kind === "up" && isFiniteNumber( value.levels ) && value.levels >= 0 )
		|| ( value.kind === "walk" && isOneOf( directions, value.direction ) ) );

const isMotionState = ( value: unknown ): value is MotionState =>
	isRecord( value )
	&& isFiniteNumber( value.rate )
	&& value.rate >= 0
	&& typeof value.scripted === "boolean"
	&& typeof value.scaleDates === "boolean"
	&& typeof value.timer === "boolean";

const isFrameRecording = ( value: unknown ): value is FrameRecording =>
	isRecord( value )
	&& isOneOf( frameRecordingPhases, value.phase )
	&& isFiniteNumber( value.startedAt )
	&& typeof value.recordsCanvas === "boolean";

export const isFrameState = ( value: unknown ): value is FrameState =>
	isRecord( value )
	&& isFrameRecording( value.recording )
	&& typeof value.active === "boolean"
	&& typeof value.restoring === "boolean"
	&& isOneOf( toolModes, value.mode )
	&& isMotionState( value.motion )
	&& typeof value.outlined === "boolean"
	&& typeof value.cssDisabled === "boolean"
	&& typeof value.frozen === "boolean"
	&& ( value.colorScheme === null || value.colorScheme === "light" || value
				.colorScheme === "dark" );

export const isForwardedKey = ( value: unknown ): value is ForwardedKey =>
	isOneOf( forwardedKeys, value );

export const parentOrigin = () => {
	const origin = location.ancestorOrigins[0];
	return origin && origin !== "null" ? origin : "*";
};
