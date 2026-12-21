import type { PointerHandlers } from "../core/tool";
import type { PointerTool } from "../shared/layer";

export const createToolbox = (
	handlers: Record<PointerTool, PointerHandlers>,
	onChange: () => void
) => {
	let mode: PointerTool | null = null;
	let wanted: PointerTool | null = null;
	let isShown = false;

	const settle = () => {
		const next = isShown ? wanted : null;
		if ( next === mode ) return;
		if ( mode ) {
			handlers[mode].release();
			handlers[mode].hide();
		}
		mode = next;
		if ( mode ) {
			handlers[mode].show();
			handlers[mode].take();
		}
	};

	const setMode = ( next: PointerTool | null ) => {
		wanted = next;
		settle();
		onChange();
	};

	return {
		setMode,
		toggle: ( tool: PointerTool ) => setMode( wanted === tool ? null : tool ),
		show: () => {
			isShown = true;
			settle();
		},
		hide: () => {
			isShown = false;
			settle();
		},
		mode: () => wanted
	};
};
