import { deepElementFromPoint } from "../frames/shadowRoots";

export type PanelSurface = { host: HTMLElement; shadowRoot: ShadowRoot };

const comesFromHost = ( event: Event, host: HTMLElement ) => event.composedPath().includes( host );

const typingTagNames = [ "INPUT", "TEXTAREA", "SELECT" ];

export const isTypingElement = ( element: unknown ) =>
	element instanceof HTMLElement
	&& ( element.isContentEditable || typingTagNames.includes( element.tagName ) );

export const isTyping = ( event: Event, { host, shadowRoot }: PanelSurface ) =>
	comesFromHost( event, host )
		? isTypingElement( shadowRoot.activeElement )
		: isTypingElement( event.composedPath()[0] );

export const capturePageKeys = (
	panelSurface: PanelSurface,
	handleKey: ( event: KeyboardEvent ) => boolean
) => {
	const interceptKey = ( event: KeyboardEvent ) => {
		if ( !event.isTrusted || isTyping( event, panelSurface ) ) return;
		if ( !handleKey( event ) ) return;
		event.preventDefault();
		event.stopImmediatePropagation();
	};

	window.addEventListener( "keydown", interceptKey, { capture: true } );
	return () => window.removeEventListener( "keydown", interceptKey, { capture: true } );
};

export const pageElementAt = deepElementFromPoint;

export const pageTargetAt = ( host: HTMLElement | null, x: number, y: number ) => {
	const element = deepElementFromPoint( host, x, y );
	return element === document.documentElement || element === document.body ? null : element;
};
