import { childrenAcrossShadows, parentAcrossShadows } from "../frames/shadowRoots";

const componentSelector = [
	"button",
	"a[href]",
	"summary",
	"label",
	"input",
	"select",
	"textarea",
	"[role=button]",
	"[role=link]",
	"[role=tab]",
	"[role=menuitem]",
	"[role=checkbox]",
	"[role=switch]",
	"[role=option]"
]
	.join( ", " );
const textWrapperTags = [ "span", "strong", "em", "b", "i", "small", "code", "mark" ];
const transparent = "rgba(0, 0, 0, 0)";

const isPlainTextWrapper = ( element: Element ) => {
	if ( !textWrapperTags.includes( element.localName ) ) return false;
	const style = getComputedStyle( element );
	return style.backgroundColor === transparent
		&& style.borderTopStyle === "none"
		&& parseFloat( style.paddingLeft ) === 0
		&& parseFloat( style.paddingTop ) === 0;
};

const outermostSvgOf = ( element: Element ) => {
	let svg: Element | null = element.closest( "svg" );
	while ( svg?.parentElement?.closest( "svg" ) ) svg = svg.parentElement.closest( "svg" );
	return svg;
};

export const promote = ( element: Element ) => {
	const component = element.closest( componentSelector );
	if ( component ) return component;
	if ( element instanceof SVGElement ) return outermostSvgOf( element ) ?? element;
	const parent = parentAcrossShadows( element );
	return isPlainTextWrapper( element ) && parent && parent.localName !== "body"
		? parent
		: element;
};

export const adjust = ( element: Element, direction: "parent" | "child" ) => {
	if ( direction === "parent" ) {
		const parent = parentAcrossShadows( element );
		return parent && parent.localName !== "html" ? parent : element;
	}
	return childrenAcrossShadows( element )[0] ?? element;
};
