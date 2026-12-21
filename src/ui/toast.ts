import { createElement } from "./dom";

const toastDurationMs = 1800;

export const createToast = () => {
	const element = createElement( "div", { class: "toast", role: "status" } );
	element.hidden = true;
	let timer: ReturnType<typeof setTimeout> | undefined;

	return {
		element,
		show: ( text: string ) => {
			element.textContent = text;
			element.hidden = false;
			clearTimeout( timer );
			timer = setTimeout( () => element.hidden = true, toastDurationMs );
		}
	};
};
