import { createSignal, onCleanup } from "solid-js";

export const createMenu = () => {
	const [ isOpen, setOpen ] = createSignal( false );
	let container: HTMLElement | undefined;
	const closeOnOutside = ( event: PointerEvent ) => {
		if ( !( event.target instanceof Node ) || !container?.contains( event.target ) ) {
			setOpen( false );
		}
	};
	const closeOnEscape = ( event: KeyboardEvent ) => {
		if ( event.key === "Escape" ) setOpen( false );
	};
	document.addEventListener( "pointerdown", closeOnOutside );
	document.addEventListener( "keydown", closeOnEscape );
	onCleanup( () => {
		document.removeEventListener( "pointerdown", closeOnOutside );
		document.removeEventListener( "keydown", closeOnEscape );
	} );
	return {
		isOpen,
		toggle: () => setOpen( !isOpen() ),
		close: () => setOpen( false ),
		attach: ( element: HTMLElement ) => {
			container = element;
		}
	};
};
