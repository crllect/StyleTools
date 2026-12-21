import { createElement } from "./dom";

export const confirmingButton = (
	{ label, question, yes, onConfirm, buttonClass = "", dangerClass = "danger" }: {
		label: string;
		question: string;
		yes: string;
		onConfirm: () => void;
		buttonClass?: string;
		dangerClass?: string;
	}
) => {
	const container = createElement( "span", { class: "confirm" } );
	const ask = createElement( "button", { class: buttonClass }, label );
	const showButton = () => container.replaceChildren( ask );
	const yesButton = createElement( "button", { class: dangerClass }, yes );
	const cancelButton = createElement( "button", { class: buttonClass }, "Cancel" );
	const askRow = createElement(
		"span",
		{ class: "confirmRow", role: "group", "aria-label": question },
		createElement( "span", { class: "confirmText" }, question ),
		yesButton,
		cancelButton
	);
	ask.addEventListener( "click", () => container.replaceChildren( askRow ) );
	cancelButton.addEventListener( "click", showButton );
	yesButton.addEventListener( "click", () => {
		showButton();
		onConfirm();
	} );
	showButton();
	return container;
};
