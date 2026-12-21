import type { CanvasFrames } from "./canvasFrames";
import type { HoverSample } from "./hoverTrack";
import type { Marker, Sample } from "./recordingTracks";

export type Change =
	| {
		time: number;
		kind: "attribute";
		target: Element;
		name: string;
		namespace: string | null;
		before: string | null;
		after: string | null;
	}
	| { time: number; kind: "text"; target: CharacterData; before: string; after: string }
	| {
		time: number;
		kind: "children";
		target: Node;
		added: Node[];
		removed: Node[];
		next: Node | null;
	};

export const replayHiddenAttribute = "data-st-replay-hidden";

export const replayHiddenCss = `[${replayHiddenAttribute}] { display: none !important; }`;

export type ScrollSample = { time: number; x: number; y: number };

export type ElementSample = { time: number; element: Element | null };

export type ImageSample = { time: number; element: HTMLImageElement };

export type FieldElement = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

export type ValueSample = { time: number; element: FieldElement; value: string };

export type AnimationKind = "css" | "transition" | "script";

export type AnimationSource = {
	kind: AnimationKind;
	owner: Element | null;
	pseudoElement: string | null;
	name: string;
};

export type GhostSpan = {
	from: number;
	to: number;
	animation: Animation | null;
	target: Element;
	pseudoElement: string | null;
	keyframes: Keyframe[];
	timing: EffectTiming;
};

export type RecordingData = {
	duration: number;
	changes: Change[];
	animationTracks: Map<string, Sample[]>;
	animationSources: Map<string, AnimationSource>;
	ghostSpans: ReadonlyMap<string, GhostSpan[]>;
	endRunning: Map<string, boolean>;
	mediaTracks: Map<HTMLMediaElement, Sample[]>;
	svgTracks: Map<SVGSVGElement, Sample[]>;
	windowScroll: ScrollSample[];
	elementScroll: Map<Element, ScrollSample[]>;
	canvasFrames: CanvasFrames;
	images: ImageSample[];
	hover: HoverSample[];
	focus: ElementSample[];
	values: ValueSample[];
	endValues: Map<FieldElement, string>;
	markers: Marker[];
};

export const isKeyframeEffect = ( effect: AnimationEffect | null ): effect is KeyframeEffect =>
	effect !== null && "getKeyframes" in effect;

const isCssAnimation = ( animation: Animation ): animation is CSSAnimation =>
	"animationName" in animation;

export const isCssTransition = ( animation: Animation ): animation is CSSTransition =>
	"transitionProperty" in animation;

export const isOnDocumentTimeline = ( animation: Animation ) =>
	animation.timeline !== null && !( "source" in animation.timeline );

export const animationSourceOf = ( animation: Animation ): AnimationSource => {
	const effect = isKeyframeEffect( animation.effect ) ? animation.effect : null;
	const owner = effect?.target ?? null;
	const pseudoElement = effect?.pseudoElement ?? null;
	if ( isCssAnimation( animation ) ) {
		return { kind: "css", owner, pseudoElement, name: animation.animationName };
	}
	if ( isCssTransition( animation ) ) {
		return { kind: "transition", owner, pseudoElement, name: animation.transitionProperty };
	}
	return { kind: "script", owner, pseudoElement, name: "" };
};

export const animationKeyOf = (
	{ kind, owner, pseudoElement, name }: AnimationSource,
	ownerId: number,
	animationId: number
) => kind === "script"
	? `script:${animationId}`
	: `${kind}:${owner ? `${ownerId}${pseudoElement ?? ""}` : "0"}:${name}`;

const textInputTypes = new Set( [ "text", "search", "email", "url", "tel", "password" ] );

const inputTypeOf = ( element: Element ) =>
	element.localName === "input" ? ( element as HTMLInputElement ).type : null;

export const isTextField = ( element: Element ) =>
	element.localName === "textarea" || textInputTypes.has( inputTypeOf( element ) ?? "" );

export const isPasswordField = ( element: Element ) => inputTypeOf( element ) === "password";
