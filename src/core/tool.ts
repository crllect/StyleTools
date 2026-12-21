import type { Annotation } from "../shared/capture/screens";
import type { FrameState } from "../shared/frames/frames";
import type { NodeRef } from "../shared/properties";
import type { RuntimeCommand } from "../shared/protocol";
import type { MotionEngine } from "../tools/motion/engine";
import type { PixelSource } from "./color/pixels";
import type { TreeReader } from "./elements/elementExtras";
import type { FrameClient } from "./frames/frameClient";
import type { HeldKeys } from "./input/heldKeys";
import type { KeyPress } from "./input/walk";
import type { Overlay } from "./overlay/overlay";
import type { Shield } from "./overlay/shield";
import type { ChangeSource } from "./page/changeSources";
import type { ColorSchemeSwitch } from "./styles/colorScheme";
import type { PageStyles } from "./styles/pageStyles";
import type { StatePins } from "./styles/statePins";
import type { VariableEdits } from "./styles/variableEdits";

export type ToolCommand = RuntimeCommand | ({ type: "walkKey" } & KeyPress) | {
	type: "selectElement";
	element: Element;
} | { type: "refreshSelection" };

export type ToolContext = {
	host: HTMLElement;
	shadowRoot: ShadowRoot;
	overlay: Overlay;
	shield: Shield;
	heldKeys: HeldKeys;
	pageStyles: PageStyles;
	pins: StatePins;
	pixels: PixelSource;
	motion: MotionEngine;
	variableEdits: VariableEdits;
	colorScheme: ColorSchemeSwitch;
	tree: TreeReader;
	frames: FrameClient;
	wasHookedEarly: boolean;
	shareWithFrames: ( change: Partial<FrameState> ) => void;
};

export type PointerHandlers = {
	show: () => void;
	hide: () => void;
	take: () => void;
	release: () => void;
};

export type Tool = {
	reset: () => void;
	state?: () => unknown;
	saveState?: () => unknown;
	handleCommand?: ( command: ToolCommand ) => void;
	selection?: () => Element | null;
	selectedNode?: () => NodeRef | null;
	pointer?: PointerHandlers;
	annotations?: () => Annotation[];
	changes?: ChangeSource;
};

export type CreateTool = ( context: ToolContext, savedState: unknown ) => Tool;
