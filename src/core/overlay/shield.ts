import { createElement } from "../../ui/dom";
import { capturePointer } from "../input/pointerCapture";

type PointerHandler = ( event: PointerEvent ) => void;

export type ShieldHandlers = {
	onDown?: PointerHandler;
	onMove?: PointerHandler;
	onUp?: PointerHandler;
	onClick?: PointerHandler;
	onLeave?: PointerHandler;
};

export type Shield = ReturnType<typeof createShield>;

export const createShield = () => {
	const element = createElement( "div", { class: "shield" } );
	element.hidden = true;
	element.addEventListener( "contextmenu", ( event ) => event.preventDefault() );

	const capture = ( { onDown, onMove, onUp, onClick, onLeave }: ShieldHandlers ) => {
		const listeners = new AbortController();
		const listen = (
			eventType: "pointerdown" | "pointermove" | "pointerup" | "click" | "pointerleave",
			handler?: PointerHandler
		) => {
			if ( handler ) {
				element.addEventListener( eventType, handler, { signal: listeners.signal } );
			}
		};
		const holdPointer = ( event: PointerEvent ) =>
			void capturePointer( element, event.pointerId );

		element.addEventListener( "pointerdown", holdPointer, { signal: listeners.signal } );
		listen( "pointerdown", onDown );
		listen( "pointermove", onMove );
		listen( "pointerup", onUp );
		listen( "click", onClick );
		listen( "pointerleave", onLeave );
		element.hidden = false;

		return () => {
			listeners.abort();
			element.hidden = true;
		};
	};

	let captureCount = 0;
	let isBlocking = false;
	let isPassingThrough = false;

	const update = () => {
		element.hidden = isPassingThrough || !( captureCount > 0 || isBlocking );
	};

	return {
		element,
		capture: ( handlers: ShieldHandlers ) => {
			captureCount++;
			const release = capture( handlers );
			update();
			let isReleased = false;
			return () => {
				if ( isReleased ) return;
				isReleased = true;
				captureCount--;
				release();
				update();
			};
		},
		setPassThrough: ( enabled: boolean ) => {
			isPassingThrough = enabled;
			update();
		},
		setBlocking: ( enabled: boolean ) => {
			isBlocking = enabled;
			update();
		}
	};
};
