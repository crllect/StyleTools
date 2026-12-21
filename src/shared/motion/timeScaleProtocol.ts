import { isRecord } from "../persistenceProtocol";
import { isFiniteNumber, isShortText, isTextList } from "../validate";

export const timeScaleEventName = "st-time-scale";
export const gsapQueryEventName = "st-gsap";
export const gsapListEventName = "st-gsap-list";
export const gsapTargetEventName = "st-gsap-target";
export const maxListedTweens = 50;
export const maxTweenTargets = 20;
export const maxTweenProperties = 12;

export type TimeScaleCommand =
	| { kind: "rate"; rate: number }
	| { kind: "step"; milliseconds: number }
	| { kind: "scaleDates"; enabled: boolean }
	| { kind: "freeze"; frozen: boolean }
	| { kind: "restore" }
	| { kind: "unwrapTimers"; enabled: boolean }
	| { kind: "gsapSeek"; id: number; seconds: number }
	| { kind: "gsapRelease"; id: number };

export type GsapTweenInfo = {
	id: number;
	duration: number;
	totalDuration: number;
	repeat: number;
	repeatDelay: number;
	delay: number;
	totalTime: number;
	ease: string;
	properties: string[];
};

const tweenNumberKeys = [
	"id",
	"duration",
	"totalDuration",
	"repeat",
	"repeatDelay",
	"delay",
	"totalTime"
] as const;

export const isGsapTweenInfo = ( value: unknown ): value is GsapTweenInfo =>
	isRecord( value )
	&& tweenNumberKeys.every( ( key ) => isFiniteNumber( value[key] ) )
	&& isShortText( value.ease )
	&& isTextList( value.properties, maxTweenProperties );

export const parseGsapTweens = ( text: string ): GsapTweenInfo[] => {
	try {
		const parsed: unknown = JSON.parse( text );
		return Array.isArray( parsed )
			? parsed.slice( 0, maxListedTweens ).filter( isGsapTweenInfo )
			: [];
	} catch {
		return [];
	}
};

export type MotionState = { rate: number; scripted: boolean; scaleDates: boolean; timer: boolean };

export const defaultMotionState: MotionState = {
	rate: 1,
	scripted: true,
	scaleDates: false,
	timer: false
};

export const dispatchTimeScaleCommand = ( command: TimeScaleCommand ) => {
	document.dispatchEvent(
		new CustomEvent( timeScaleEventName, { detail: JSON.stringify( command ) } )
	);
};
