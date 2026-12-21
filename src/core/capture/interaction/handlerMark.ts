import { handlersMarker } from "../../../shared/frames/devtools";

const markLifetimeMs = 2000;

type Mark = { element: Element; token: string };

export const createHandlerMark = () => {
	let marked: Mark | null = null;

	const unmark = () => {
		if ( marked?.element.getAttribute( handlersMarker ) === marked?.token ) {
			marked?.element.removeAttribute( handlersMarker );
		}
		marked = null;
	};

	const mark = ( element: Element | null ) => {
		unmark();
		if ( !element?.isConnected ) return null;
		const current = { element, token: crypto.randomUUID() };
		element.setAttribute( handlersMarker, current.token );
		marked = current;
		setTimeout( () => {
			if ( marked === current ) unmark();
		}, markLifetimeMs );
		return current.token;
	};

	return { mark, unmark };
};
