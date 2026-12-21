import type { PanelSurface } from "./pageInput";
import { isTyping } from "./pageInput";

export type ShortcutActions = {
	select: () => void;
	measure: () => void;
	capture: () => void;
	pickColor: () => void;
	toggleTimer: () => void;
	togglePause: () => void;
	flipColorScheme: () => void;
	passThrough: ( enabled: boolean ) => void;
};

const modifierOnlyKeys = [ "Alt" ];

export const passThroughKey = "z";

export const actionForKey = ( actions: ShortcutActions, key: string ) => {
	const actionByKey: Record<string, () => void> = {
		v: actions.select,
		m: actions.measure,
		c: actions.capture,
		i: actions.pickColor,
		t: actions.toggleTimer,
		" ": actions.togglePause,
		p: actions.togglePause,
		d: actions.flipColorScheme
	};
	return Object.hasOwn( actionByKey, key ) ? actionByKey[key] : undefined;
};

export const captureShortcuts = ( surface: PanelSurface, actions: ShortcutActions ) => {
	const consume = ( event: KeyboardEvent ) => {
		event.preventDefault();
		event.stopImmediatePropagation();
	};

	const isPlainKey = ( event: KeyboardEvent ) =>
		!event.ctrlKey && !event.metaKey && !event.altKey && !isTyping( event, surface );

	const onKeyDown = ( event: KeyboardEvent ) => {
		if ( !event.isTrusted ) return;
		if ( modifierOnlyKeys.includes( event.key ) && !isTyping( event, surface ) ) {
			event.preventDefault();
			return;
		}
		if ( !isPlainKey( event ) ) return;
		const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
		if ( key === passThroughKey ) {
			consume( event );
			if ( !event.repeat ) actions.passThrough( true );
			return;
		}
		const action = actionForKey( actions, key );
		if ( !action || event.shiftKey ) return;
		consume( event );
		if ( !event.repeat ) action();
	};

	const onKeyUp = ( event: KeyboardEvent ) => {
		if ( !event.isTrusted ) return;
		if ( event.key.toLowerCase() === passThroughKey ) actions.passThrough( false );
		if ( modifierOnlyKeys.includes( event.key ) ) event.preventDefault();
	};

	window.addEventListener( "keydown", onKeyDown, { capture: true } );
	window.addEventListener( "keyup", onKeyUp, { capture: true } );
	return () => {
		window.removeEventListener( "keydown", onKeyDown, { capture: true } );
		window.removeEventListener( "keyup", onKeyUp, { capture: true } );
	};
};
