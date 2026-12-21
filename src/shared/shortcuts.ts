import type { PointerTool } from "./layer";

type KeyRow = readonly [ string, string ];

export const shortcuts: readonly KeyRow[] = [
	[ "V", "Select" ],
	[ "M", "Measure" ],
	[ "C", "Capture" ],
	[ "I", "Pick a color" ],
	[ "T", "Motion settings on or off" ],
	[ "P / Space", "Pause everything" ],
	[ "D", "Flip light and dark" ],
	[ "Hold Alt", "Distances to what you hover" ],
	[ "Hold Z", "Click through to the page" ],
	[ "Up / Down", "Parent / first child" ],
	[ "Left / Right, Tab", "Previous / next sibling" ],
	[ "Arrows in Measure", "Move the measurement (Shift: 10px)" ]
];

export const toolHints: Record<PointerTool, readonly KeyRow[]> = {
	select: [
		[ "Click", "Select, including inside iframes" ],
		[ "Click the empty page", "Clear the selection" ],
		[ "Rest the pointer", "Pick from the elements stacked underneath" ],
		[ "Hold Alt", "Distances from the selection to what you hover" ],
		[ "Up / Down", "Parent / first child" ],
		[ "Left / Right, Tab", "Previous / next sibling" ]
	],
	measure: [
		[ "Click", "Fit to the element" ],
		[ "Drag", "Draw a measurement" ],
		[ "Alt + drag", "Draw from the center (rectangle and circle)" ],
		[ "Shift + drag", "Draw a square or a straight line" ],
		[ "Drag a measurement", "Move it" ],
		[ "Double-click", "Select the measurement on top" ],
		[ "Drag a handle", "Resize it" ],
		[ "Arrows", "Move the selected measurement (Shift: 10px)" ],
		[ "Alt + arrows", "Move its end point (Shift: 10px)" ],
		[ "Delete", "Remove the selected measurement" ]
	],
	capture: [
		[ "Click", "Capture the component under the pointer" ],
		[ "Drag", "Capture a region as an image" ],
		[ "Up / Down", "Parent / first child" ]
	],
	pick: [
		[ "Click or Enter", "Copy the color" ],
		[ "Hold Shift", "Aim slower" ],
		[ "Arrows", "Move one pixel (Shift: 10 pixels)" ]
	]
};
