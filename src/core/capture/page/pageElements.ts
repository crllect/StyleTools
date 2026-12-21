import type { PageElement, PageElements } from "../../../shared/capture/pageCompare";
import { isOwnHost, shadowRootOf } from "../../frames/shadowRoots";
import { withoutBuildHash } from "../../selectors/classNames";
import { shortNameOf } from "../../selectors/plainSelector";

export const comparedProperties = [
	"display",
	"position",
	"z-index",
	"visibility",
	"opacity",
	"color",
	"background-color",
	"background-image",
	"border-top-width",
	"border-right-width",
	"border-bottom-width",
	"border-left-width",
	"border-top-style",
	"border-top-color",
	"border-top-left-radius",
	"box-shadow",
	"outline-style",
	"transform",
	"filter",
	"font-family",
	"font-size",
	"font-weight",
	"font-style",
	"line-height",
	"letter-spacing",
	"text-align",
	"text-decoration-line",
	"text-transform",
	"padding-top",
	"padding-right",
	"padding-bottom",
	"padding-left",
	"margin-top",
	"margin-right",
	"margin-bottom",
	"margin-left",
	"gap",
	"flex-direction",
	"justify-content",
	"align-items",
	"grid-template-columns",
	"overflow-x",
	"overflow-y"
];

const maxElements = 4000;
const maxValueLength = 160;
const maxTextLength = 80;
const maxSignatureClasses = 3;
const skippedTags = new Set( [
	"head",
	"script",
	"style",
	"link",
	"meta",
	"noscript",
	"template",
	"title",
	"base"
] );

const signatureOf = ( element: Element ) => {
	const id = element.id ? `#${element.id}` : "";
	const classes = [ ...element.classList ]
		.slice( 0, maxSignatureClasses )
		.map( ( className ) => `.${withoutBuildHash( className )}` )
		.join( "" );
	return `${element.localName}${id}${classes}`;
};

const ownTextOf = ( element: Element ) =>
	[ ...element.childNodes ]
		.filter( ( node ) => node.nodeType === Node.TEXT_NODE )
		.map( ( node ) => node.textContent ?? "" )
		.join( " " )
		.replace( /\s+/g, " " )
		.trim()
		.slice( 0, maxTextLength );

const childrenOf = ( element: Element ) => [
	...shadowRootOf( element )?.children ?? [],
	...element.children
];

export const pageElementsOf = ( isOurs: ( element: Element ) => boolean ): PageElements => {
	const styles: string[][] = [];
	const styleIndex = new Map<string, number>();
	const elements: PageElement[] = [];
	const indexOfStyle = ( values: string[] ) => {
		const key = values.join( "\u0000" );
		const known = styleIndex.get( key );
		if ( known !== undefined ) return known;
		styles.push( values );
		styleIndex.set( key, styles.length - 1 );
		return styles.length - 1;
	};
	const stack: { element: Element; parent: number }[] = [
		{ element: document.documentElement, parent: -1 }
	];
	let truncated = false;
	while ( stack.length > 0 ) {
		const next = stack.pop();
		if ( !next ) break;
		const { element, parent } = next;
		if ( skippedTags.has( element.localName ) || isOurs( element ) || isOwnHost( element ) ) {
			continue;
		}
		if ( elements.length >= maxElements ) {
			truncated = true;
			break;
		}
		const style = getComputedStyle( element );
		const rect = element.getBoundingClientRect();
		const index = elements.length;
		elements.push( {
			parent,
			tag: element.localName,
			signature: signatureOf( element ),
			label: shortNameOf( element ),
			box: [
				Math.round( rect.left + scrollX ),
				Math.round( rect.top + scrollY ),
				Math.round( rect.width ),
				Math.round( rect.height )
			],
			style: indexOfStyle(
				comparedProperties.map( ( property ) =>
					( style.getPropertyValue( property ) ?? "" ).slice( 0, maxValueLength )
				)
			),
			text: ownTextOf( element )
		} );
		if ( style.display === "none" ) continue;
		childrenOf( element )
			.reverse()
			.forEach( ( child ) => stack.push( { element: child, parent: index } ) );
	}
	return { properties: comparedProperties, styles, elements, truncated };
};
