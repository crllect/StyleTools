import type { ColorScheme } from "./color/colorScheme";
import { isColorScheme } from "./color/colorScheme";
import { isRecord } from "./persistenceProtocol";
import { isOneOf } from "./validate";

export const pointerTools = [ "select", "measure", "capture", "pick" ] as const;

export type PointerTool = typeof pointerTools[number];

export const switchTools = [ "timer", "pause", "scheme" ] as const;

export type SwitchTool = typeof switchTools[number];

export type ToolToggle = PointerTool | SwitchTool;

export type ToolMode = PointerTool | "none";

export const toolToggles: readonly ToolToggle[] = [ ...pointerTools, ...switchTools ];

export type LayerState = {
	mode: PointerTool | null;
	timer: boolean;
	paused: boolean;
	colorScheme: ColorScheme | null;
};

export const toolLabels: Record<ToolToggle, string> = {
	select: "Select",
	measure: "Measure",
	capture: "Capture",
	pick: "Pick color",
	timer: "Motion settings",
	pause: "Pause",
	scheme: "Flip light/dark"
};

export const toolKeys: Record<ToolToggle, string> = {
	select: "V",
	measure: "M",
	capture: "C",
	pick: "I",
	timer: "T",
	pause: "P",
	scheme: "D"
};

export const isToolOn = ( tool: ToolToggle, state: LayerState ) => {
	if ( tool === "timer" ) return state.timer;
	if ( tool === "pause" ) return state.paused;
	if ( tool === "scheme" ) return state.colorScheme !== null;
	return state.mode === tool;
};

export const isToolToggle = ( value: unknown ): value is ToolToggle =>
	isOneOf( toolToggles, value );

export const isLayerState = ( value: unknown ): value is LayerState =>
	isRecord( value )
	&& ( value.mode === null || isOneOf( pointerTools, value.mode ) )
	&& typeof value.timer === "boolean"
	&& typeof value.paused === "boolean"
	&& ( value.colorScheme === null || isColorScheme( value.colorScheme ) );
