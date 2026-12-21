import type { ComponentCapture } from "../../shared/capture/components";
import { cleanCssOf } from "../../shared/capture/components";
import { htmlElement } from "../html";
import { tailwindMarkupOf } from "./css/tailwind";
import { formatHtml, reactOf } from "./markup/markup";

const className = "image";
const kind = "Image";

export const imageCaptureOf = (
	dataUrl: string,
	size: { width: number; height: number },
	name: string
): ComponentCapture => {
	const width = Math.round( size.width );
	const height = Math.round( size.height );
	const image = htmlElement( "img" );
	image.setAttribute( "class", className );
	image.setAttribute( "src", dataUrl );
	image.setAttribute( "alt", name );
	image.setAttribute( "width", String( width ) );
	image.setAttribute( "height", String( height ) );
	const capture: ComponentCapture = {
		name,
		kind,
		className,
		html: image.outerHTML,
		rules: [ {
			state: "default",
			className,
			pseudoElement: "",
			declarations: [ "display: block;", `width: ${width}px;`, `height: ${height}px;` ]
		} ],
		statesWithStyles: [ "default" ],
		disabledSelector: ":disabled",
		usesDisabledAttribute: false,
		browserFocusRing: false,
		rootCss: "",
		rootVariables: [],
		scopedCss: [],
		backdrop: "#ffffff",
		anatomy: {
			width,
			height,
			padding: { top: 0, right: 0, bottom: 0, left: 0 },
			gap: null,
			radius: 0,
			parts: []
		},
		variants: [],
		tokensUsed: [],
		code: {
			css: "",
			html: "",
			react: "",
			tailwind: "",
			tailwindReact: "",
			theme: "",
			js: ""
		},
		size: { width, height },
		rootShift: { x: 0, y: 0 },
		sourceUrl: location.href,
		sourceTitle: document.title,
		handlers: [],
		animations: []
	};
	const tailwindImage = tailwindMarkupOf( image, capture ) ?? image;
	return {
		...capture,
		code: {
			css: cleanCssOf( capture ),
			html: formatHtml( image ),
			react: reactOf( image, name, kind ),
			tailwind: formatHtml( tailwindImage ),
			tailwindReact: reactOf( tailwindImage, name, kind ),
			theme: "",
			js: ""
		}
	};
};
