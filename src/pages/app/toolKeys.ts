import { onCleanup } from "solid-js";
import type { PointerTool, SwitchTool } from "../../shared/layer";

type ToolKeyActions = {
	toggle: ( tool: PointerTool | SwitchTool ) => void;
	holdPassThrough: ( held: boolean ) => void;
};

const passThroughKey = "z";

const modeKeys: Record<string, PointerTool> = {
	v: "select",
	m: "measure",
	c: "capture",
	i: "pick"
};

const switchKeys: Record<string, SwitchTool> = { t: "timer", p: "pause", d: "scheme" };

const nonTextInputs = [
	"checkbox",
	"radio",
	"button",
	"submit",
	"reset",
	"range",
	"color",
	"file"
];

const takesText = ( element: unknown ) => {
	if ( element instanceof HTMLInputElement ) return !nonTextInputs.includes( element.type );
	return element instanceof HTMLTextAreaElement
		|| element instanceof HTMLSelectElement
		|| ( element instanceof HTMLElement && element.isContentEditable );
};

export const listenToToolKeys = ( isLive: () => boolean, actions: ToolKeyActions ) => {
	let isPointerFocus = false;
	const notePointer = () => isPointerFocus = true;
	const noteTab = ( event: KeyboardEvent ) => {
		if ( event.key === "Tab" ) isPointerFocus = false;
	};
	const dropPointerFocus = () => {
		const focused = document.activeElement;
		if ( isPointerFocus && focused instanceof HTMLElement && focused !== document.body ) {
			focused.blur();
		}
	};
	const onKeyDown = ( event: KeyboardEvent ) => {
		if ( event.repeat || event.defaultPrevented || !isLive() ) return;
		if ( event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ) return;
		if ( takesText( event.composedPath()[0] ) ) return;
		const key = event.key.toLowerCase();
		const mode = Object.hasOwn( modeKeys, key ) ? modeKeys[key] : undefined;
		const tool = Object.hasOwn( switchKeys, key ) ? switchKeys[key] : undefined;
		const toggled = mode ?? tool;
		if ( !toggled ) return;
		actions.toggle( toggled );
		dropPointerFocus();
		event.preventDefault();
	};
	let holdsPassThrough = false;
	const holdPassThrough = ( held: boolean ) => {
		if ( held === holdsPassThrough ) return;
		holdsPassThrough = held;
		actions.holdPassThrough( held );
	};
	const onPassThroughDown = ( event: KeyboardEvent ) => {
		if ( event.key.toLowerCase() !== passThroughKey || event.defaultPrevented || !isLive() ) {
			return;
		}
		if ( event.ctrlKey || event.metaKey || event.altKey ) return;
		if ( takesText( event.composedPath()[0] ) ) return;
		event.preventDefault();
		dropPointerFocus();
		holdPassThrough( true );
	};
	const onPassThroughUp = ( event: KeyboardEvent ) => {
		if ( event.key.toLowerCase() === passThroughKey ) holdPassThrough( false );
	};
	const release = () => holdPassThrough( false );
	window.addEventListener( "pointerdown", notePointer, true );
	window.addEventListener( "keydown", noteTab, true );
	window.addEventListener( "keydown", onKeyDown );
	window.addEventListener( "keydown", onPassThroughDown );
	window.addEventListener( "keyup", onPassThroughUp );
	window.addEventListener( "blur", release );
	onCleanup( () => {
		window.removeEventListener( "pointerdown", notePointer, true );
		window.removeEventListener( "keydown", noteTab, true );
		window.removeEventListener( "keydown", onKeyDown );
		window.removeEventListener( "keydown", onPassThroughDown );
		window.removeEventListener( "keyup", onPassThroughUp );
		window.removeEventListener( "blur", release );
		release();
	} );
};
