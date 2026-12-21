const transparent = "rgba(0, 0, 0, 0)";
const textTags = [
	"h1",
	"h2",
	"h3",
	"h4",
	"h5",
	"h6",
	"p",
	"span",
	"label",
	"strong",
	"em",
	"small",
	"li",
	"blockquote",
	"code"
];
const imageTags = [ "img", "picture" ];
const inputTags = [ "input", "textarea", "select" ];

export const ownText = ( element: Element ) =>
	[ ...element.childNodes ]
		.filter( ( node ) => node.nodeType === Node.TEXT_NODE )
		.map( ( node ) => node.textContent ?? "" )
		.join( "" )
		.replace( /\s+/g, " " )
		.trim();

const looksLikeButton = ( element: Element, style: CSSStyleDeclaration ) =>
	element.localName === "button"
	|| element.getAttribute( "role" ) === "button"
	|| ( element.localName === "a"
		&& ( style.backgroundColor !== transparent || style.borderTopStyle !== "none" ) );

export const componentKindOf = ( element: Element, style: CSSStyleDeclaration ) => {
	const tag = element.localName;
	if ( tag === "body" || tag === "html" ) return "Page";
	if ( looksLikeButton( element, style ) ) return "Button";
	if ( tag === "a" ) return "Link";
	if ( imageTags.includes( tag ) ) return "Image";
	if ( tag === "svg" ) return "Vector";
	if ( tag === "video" ) return "Video";
	if ( tag === "canvas" ) return "Canvas";
	if ( tag === "iframe" ) return "Embed";
	if ( inputTags.includes( tag ) ) return "Input";
	if ( textTags.includes( tag ) && element.children.length === 0 ) return "Text";
	return element.children.length > 0 ? "Frame" : ownText( element ) ? "Text" : "Rectangle";
};
