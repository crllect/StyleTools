import { makePortable } from "../../../tools/rip/portableHtml";
import { htmlElement } from "../../html";
import { cloneFlat, elementPairsOf, flatChildNodesOf, flatElementsOf, flatParentOf } from "./flatTree";
import type { ExternalSymbols, IsAuthored, ReferencesOf } from "./svgParts";
import { bakePresentation, bakedDefinitionOf, definitionsElementOf, memoizedReferences, noExternalSymbols, outsideDefinitionsFor, pointLinkAt } from "./svgParts";

type ClassedNode = {
	element: Element;
	className: string;
	style?: string;
	removedAttributes?: string[];
};

type Whitespace = "preserved" | "inline";

const keptHtmlAttributes = [
	"href",
	"src",
	"srcset",
	"alt",
	"type",
	"name",
	"value",
	"placeholder",
	"for",
	"role",
	"title",
	"target",
	"rel",
	"width",
	"height",
	"tabindex",
	"min",
	"max",
	"step",
	"checked",
	"selected",
	"disabled",
	"readonly",
	"required",
	"multiple",
	"rows",
	"cols",
	"maxlength",
	"minlength",
	"pattern",
	"autocomplete",
	"inputmode",
	"list",
	"accept",
	"sizes",
	"media",
	"colspan",
	"rowspan",
	"span",
	"start",
	"reversed",
	"open",
	"dir",
	"lang",
	"label",
	"size",
	"low",
	"high",
	"optimum",
	"poster",
	"kind",
	"srclang",
	"default",
	"autoplay",
	"muted",
	"loop",
	"playsinline",
	"controls",
	"wrap"
];
const droppedSvgAttributes = [ "class", "style" ];
const voidElements = [
	"area",
	"br",
	"col",
	"embed",
	"hr",
	"img",
	"input",
	"link",
	"meta",
	"source",
	"track",
	"wbr"
];
const reactAttributeNames: Record<string, string> = {
	class: "className",
	for: "htmlFor",
	tabindex: "tabIndex",
	readonly: "readOnly",
	maxlength: "maxLength",
	minlength: "minLength",
	srcset: "srcSet",
	autocomplete: "autoComplete",
	inputmode: "inputMode",
	colspan: "colSpan",
	rowspan: "rowSpan",
	autoplay: "autoPlay",
	playsinline: "playsInline",
	crossorigin: "crossOrigin",
	enterkeyhint: "enterKeyHint",
	contenteditable: "contentEditable",
	viewbox: "viewBox",
	"xlink:href": "xlinkHref"
};
const indentUnit = "\t";
const whitespaceOf = new WeakMap<Element, Whitespace>();
const inlineBoxes = new WeakSet<Element>();

const isInlineContent = ( node: Node ) =>
	node.nodeType === Node.TEXT_NODE
		? /\S/.test( node.textContent ?? "" )
		: node instanceof Element && getComputedStyle( node ).display.startsWith( "inline" );

const whitespaceFor = ( element: Element ): Whitespace | null => {
	if ( element instanceof SVGElement ) return null;
	const style = getComputedStyle( element );
	if ( /pre|break-spaces/.test( style.whiteSpace ) ) return "preserved";
	if ( /flex|grid/.test( style.display ) ) return null;
	return flatChildNodesOf( element ).some( isInlineContent ) ? "inline" : null;
};

const removeComments = ( root: Element ) => {
	const walker = document.createTreeWalker( root, NodeFilter.SHOW_COMMENT );
	const comments: Node[] = [];
	while ( walker.nextNode() ) comments.push( walker.currentNode );
	comments.forEach( ( comment ) => comment.parentNode?.removeChild( comment ) );
};

const copyWhitespace = ( from: Element, to: Element ) => {
	const sources = [ from, ...from.querySelectorAll( "*" ) ];
	const targets = [ to, ...to.querySelectorAll( "*" ) ];
	sources.forEach( ( source, index ) => {
		const target = targets[index];
		const whitespace = whitespaceOf.get( source );
		if ( !target ) return;
		if ( whitespace ) whitespaceOf.set( target, whitespace );
		if ( inlineBoxes.has( source ) ) inlineBoxes.add( target );
	} );
};

export const cloneMarkup = ( markup: Element ) => {
	const clone = markup.cloneNode( true );
	if ( !( clone instanceof Element ) ) return null;
	copyWhitespace( markup, clone );
	return clone;
};

const frameworkAttribute = /^data-(v-[\da-f]{6,}|astro-cid-[\w]+|svelte-[\w]+|reactroot)$/;

const idReferences = [ "for", "aria-labelledby", "aria-describedby", "aria-controls", "list" ];

const idsReferencedWithin = ( elements: Element[], referencesOf: ReferencesOf ) =>
	new Set(
		elements.flatMap( ( element ) => [
			...idReferences.flatMap( ( name ) =>
				element.getAttribute( name )?.split( /\s+/ ) ?? []
			),
			...referencesOf( element )
		] )
	);

const keepsAttribute = ( element: Element, name: string, keptIds: Set<string> ) => {
	if ( name.startsWith( "on" ) || frameworkAttribute.test( name ) ) return false;
	if ( name.startsWith( "data-st-" ) ) return false;
	if ( name === "id" ) return keptIds.has( element.getAttribute( "id" ) ?? "" );
	if ( element instanceof SVGElement ) return !droppedSvgAttributes.includes( name );
	return keptHtmlAttributes.includes( name ) || name.startsWith( "aria-" );
};

const addOutsideDefinitions = (
	elements: Element[],
	clone: Element,
	referencesOf: ReferencesOf,
	{ isAuthored, external }: { isAuthored: IsAuthored; external: ExternalSymbols }
) => {
	const definitions = [
		...outsideDefinitionsFor( elements, referencesOf ).flatMap( ( definition ) =>
			bakedDefinitionOf( definition, isAuthored ) ?? []
		),
		...external.definitions.map( ( definition ) => definition.cloneNode( true ) as Element )
	];
	const svg = clone.matches( "svg" ) ? clone : clone.querySelector( "svg" );
	if ( definitions.length === 0 || !svg ) return;
	svg.append( definitionsElementOf( definitions ) );
};

const stateInputTypes = [
	"range",
	"number",
	"color",
	"date",
	"time",
	"datetime-local",
	"month",
	"week"
];

const textInputTypes = [ "text", "search", "url", "email", "tel", "password" ];

const setFlag = ( element: Element, name: string, isOn: boolean ) => {
	if ( isOn ) element.setAttribute( name, "" );
	else element.removeAttribute( name );
};

const isNativelyFocusable = ( element: Element ) =>
	element.matches( "button, input, select, textarea, summary, a[href], area[href]" );

export const copyFormState = (
	original: Element,
	copy: Element,
	{ savesText = false }: { savesText?: boolean } = {}
) => {
	if ( original instanceof HTMLInputElement ) {
		if ( original.type === "checkbox" || original.type === "radio" ) {
			setFlag( copy, "checked", original.checked );
		} else if ( stateInputTypes.includes( original.type ) && original.value !== "" ) {
			copy.setAttribute( "value", original.value );
		} else if (
			savesText
			&& textInputTypes.includes( original.type )
			&& original.value !== ""
		) {
			copy.setAttribute( "value", original.value );
		}
	}
	if ( original instanceof HTMLTextAreaElement && savesText ) {
		copy.textContent = original.value;
	}
	if ( original instanceof HTMLOptionElement ) setFlag( copy, "selected", original.selected );
};

const dataUrlOf = ( image: HTMLImageElement ) => {
	if ( !image.complete || image.naturalWidth === 0 ) return null;
	const canvas = document.createElement( "canvas" );
	canvas.width = image.naturalWidth;
	canvas.height = image.naturalHeight;
	const context = canvas.getContext( "2d" );
	if ( !context ) return null;
	try {
		context.drawImage( image, 0, 0 );
		return canvas.toDataURL();
	} catch {
		return null;
	}
};

export const resolveImage = ( original: HTMLImageElement, copy: Element ) => {
	const source = original.currentSrc;
	if ( !source ) return;
	copy.setAttribute(
		"src",
		source.startsWith( "blob:" ) ? dataUrlOf( original ) ?? source : source
	);
	copy.removeAttribute( "srcset" );
	copy.removeAttribute( "sizes" );
	const picture = copy.parentElement;
	if ( picture?.localName === "picture" ) {
		picture.querySelectorAll( ":scope > source" ).forEach( ( candidate ) =>
			candidate.remove()
		);
	}
};

const unportableElements = "style, link";

export type GhostCopy = { element: Element; parent: Element; nextSibling: Node | null };

export type MarkupOptions = {
	addsButtonTypes?: boolean;
	isAuthored: IsAuthored;
	ghosts?: GhostCopy[];
	stills?: ReadonlyMap<Element, string>;
	external?: ExternalSymbols;
};

type CopyPair = { original: Element; copy: Element };

const placeGhosts = ( copyOf: Map<Node, Node>, ghosts: GhostCopy[] ) =>
	ghosts.flatMap( ( { element, parent, nextSibling } ): CopyPair[] => {
		const parentCopy = copyOf.get( parent );
		if ( !( parentCopy instanceof Element ) ) return [];
		const ghost = cloneFlat( element );
		const nextCopy = nextSibling ? copyOf.get( nextSibling ) : null;
		parentCopy.insertBefore(
			ghost.copy,
			nextCopy?.parentNode === parentCopy ? nextCopy : null
		);
		ghost.copyOf.forEach( ( to, from ) => copyOf.set( from, to ) );
		return elementPairsOf( ghost.copyOf );
	} );

const stillAttributes = [ "class", "style", "id", "title", "role" ];

const keepsOnStill = ( name: string ) =>
	stillAttributes.includes( name ) || name.startsWith( "aria-" );

const contentSizeOf = ( element: Element ) => {
	const style = getComputedStyle( element );
	return {
		width: Math.round( parseFloat( style.width ) || 0 ),
		height: Math.round( parseFloat( style.height ) || 0 )
	};
};

const imageForStill = ( original: Element, copy: Element ) => {
	const image = htmlElement( "img" );
	for ( const { name, value } of copy.attributes ) {
		if ( keepsOnStill( name ) ) image.setAttribute( name, value ?? "" );
	}
	const { width, height } = contentSizeOf( original );
	image.setAttribute( "alt", "" );
	if ( width > 0 ) image.setAttribute( "width", String( width ) );
	if ( height > 0 ) image.setAttribute( "height", String( height ) );
	if ( inlineBoxes.has( copy ) ) inlineBoxes.add( image );
	return image;
};

type StillLink = { element: Element; attribute: "src" | "poster"; path: string };

type ResolvedMedia = { element: Element; link: StillLink | null };

const withLiveMediaResolved = (
	original: Element,
	copy: Element,
	still: string | undefined
): ResolvedMedia => {
	if ( original instanceof HTMLVideoElement ) {
		if ( copy.getAttribute( "src" )?.startsWith( "blob:" ) ) copy.removeAttribute( "src" );
		setFlag( copy, "muted", original.muted );
		setFlag( copy, "loop", original.loop );
		if ( !original.paused ) {
			setFlag( copy, "autoplay", true );
			setFlag( copy, "playsinline", true );
		}
		return {
			element: copy,
			link: still ? { element: copy, attribute: "poster", path: still } : null
		};
	}
	if ( original instanceof HTMLIFrameElement ) {
		copy.removeAttribute( "src" );
		copy.removeAttribute( "srcdoc" );
	}
	const isReplaced = original instanceof HTMLCanvasElement
		|| original instanceof HTMLIFrameElement;
	if ( !still || !isReplaced ) return { element: copy, link: null };
	const image = imageForStill( original, copy );
	copy.replaceWith( image );
	return { element: image, link: { element: image, attribute: "src", path: still } };
};

export const cleanMarkupOf = (
	root: Element,
	nodes: ClassedNode[],
	{
		addsButtonTypes = false,
		isAuthored,
		ghosts = [],
		stills = new Map(),
		external = noExternalSymbols
	}: MarkupOptions
) => {
	const classOf = new Map( nodes.map( ( { element, className } ) => [ element, className ] ) );
	const styleOf = new Map( nodes.map( ( { element, style } ) => [ element, style ] ) );
	const removedAttributesOf = new Map(
		nodes.map( ( { element, removedAttributes } ) => [ element, removedAttributes ?? [] ] )
	);
	const originals = flatElementsOf( root );
	const referencesOf = memoizedReferences();
	const keptIds = idsReferencedWithin( originals, referencesOf );
	const { copy: flatCopy, copyOf } = cloneFlat( root );
	let clone = flatCopy;
	const stillLinks: StillLink[] = [];
	const pairs = [ ...elementPairsOf( copyOf ), ...placeGhosts( copyOf, ghosts ) ];
	pairs.forEach( ( { original, copy } ) => {
		for ( const { name } of [ ...copy.attributes ] ) {
			if ( !keepsAttribute( copy, name, keptIds ) ) copy.removeAttribute( name );
		}
		const className = classOf.get( original );
		const whitespace = whitespaceFor( original );
		if ( whitespace ) whitespaceOf.set( copy, whitespace );
		if ( getComputedStyle( original ).display === "inline" ) {
			inlineBoxes.add( copy );
		}
		const others = [ ...copy.attributes ].map( ( { name, value } ) =>
			[ name, value ] as const
		);
		for ( const [ name ] of others ) copy.removeAttribute( name );
		if ( className ) copy.setAttribute( "class", className );
		for ( const [ name, value ] of others ) {
			if ( name !== "class" ) copy.setAttribute( name, value );
		}
		const style = styleOf.get( original );
		if ( style ) copy.setAttribute( "style", style );
		copyFormState( original, copy );
		if ( original instanceof SVGElement && !className ) {
			bakePresentation( original, copy, { isAuthored } );
		}
		for ( const name of removedAttributesOf.get( original ) ?? [] ) {
			copy.removeAttribute( name );
		}
		if ( original instanceof HTMLImageElement ) resolveImage( original, copy );
		const externalHref = external.hrefOf.get( original );
		if ( externalHref ) pointLinkAt( copy, externalHref );
		if (
			addsButtonTypes
			&& copy.localName === "button"
			&& !copy.hasAttribute( "type" )
			&& !original.closest( "form" )
		) {
			copy.setAttribute( "type", "button" );
		}
		if ( copy.getAttribute( "tabindex" ) === "0" && isNativelyFocusable( copy ) ) {
			copy.removeAttribute( "tabindex" );
		}
		const resolved = withLiveMediaResolved( original, copy, stills.get( original ) );
		if ( resolved.link ) stillLinks.push( resolved.link );
		if ( copy === clone ) clone = resolved.element;
	} );
	clone.querySelectorAll( unportableElements ).forEach( ( element ) => element.remove() );
	removeComments( clone );
	clone.normalize();
	addOutsideDefinitions( originals, clone, referencesOf, { isAuthored, external } );
	const portable = makePortable( clone );
	stillLinks.forEach( ( { element, attribute, path } ) =>
		element.setAttribute( attribute, path )
	);
	return portable;
};

export const unwrapBareSpans = ( markup: Element ) => {
	for ( const span of [ ...markup.querySelectorAll( "span" ) ].reverse() ) {
		if ( span.attributes.length === 0 ) span.replaceWith( ...span.childNodes );
	}
};

const laysOutItems = /flex|grid/;

const sitsInFlow = ( element: Element | undefined ) => {
	const parent = element ? flatParentOf( element ) : null;
	return parent ? !laysOutItems.test( getComputedStyle( parent ).display ) : false;
};

export const unwrapBarePictures = ( markup: Element, root: Element ) => {
	const originals = flatElementsOf( root ).filter( ( element ) =>
		element.localName === "picture"
	);
	[ ...markup.querySelectorAll( "picture" ) ].forEach( ( picture, index ) => {
		const [ image ] = picture.children;
		const isBare = picture.attributes.length === 0 && picture.children.length === 1;
		if ( isBare && image?.localName === "img" && sitsInFlow( originals[index] ) ) {
			picture.replaceWith( image );
		}
	} );
};

const escapeHtml = ( text: string | null ) =>
	( text ?? "" ).replaceAll( "&", "&amp;" ).replaceAll( "<", "&lt;" ).replaceAll( ">", "&gt;" );

const escapeAttribute = ( text: string | null ) => escapeHtml( text ).replaceAll( "\"", "&quot;" );

const collapsedText = ( node: ChildNode ) =>
	node.nodeType === Node.TEXT_NODE
		? ( node.textContent ?? "" ).replace( /\s+/g, " " ).trim()
		: "";

const booleanAttributes = new Set( [
	"checked",
	"selected",
	"disabled",
	"readonly",
	"required",
	"multiple",
	"open",
	"controls",
	"muted",
	"loop",
	"autoplay",
	"playsinline",
	"reversed"
] );

const isBareAttribute = ( element: Element, name: string, value: string ) =>
	value === ""
	&& !( element instanceof SVGElement )
	&& booleanAttributes.has( name.toLowerCase() );

const htmlAttributes = ( element: Element ) =>
	[ ...element.attributes ]
		.map( ( { name, value } ) =>
			isBareAttribute( element, name, value ?? "" )
				? ` ${name}`
				: ` ${name}="${escapeAttribute( value )}"`
		)
		.join( "" );

const inlineHtmlOf = ( node: ChildNode ): string => {
	if ( node.nodeType === Node.TEXT_NODE ) {
		return escapeHtml( ( node.textContent ?? "" ).replace( /\s+/g, " " ) );
	}
	if ( !( node instanceof Element ) ) return "";
	const tag = node.localName;
	const open = `<${tag}${htmlAttributes( node )}>`;
	if ( voidElements.includes( tag ) ) return open;
	const content = whitespaceOf.get( node ) === "preserved"
		? node.innerHTML
		: [ ...node.childNodes ].map( inlineHtmlOf ).join( "" );
	return `${open}${content}</${tag}>`;
};

const htmlOf = ( element: Element, depth: number ): string => {
	const indent = indentUnit.repeat( depth );
	const tag = element.localName;
	const open = `${indent}<${tag}${htmlAttributes( element )}>`;
	if ( voidElements.includes( tag ) ) return open;
	const whitespace = whitespaceOf.get( element );
	if ( whitespace === "preserved" ) return `${open}${element.innerHTML}</${tag}>`;
	if ( whitespace === "inline" ) {
		const content = [ ...element.childNodes ].map( inlineHtmlOf ).join( "" );
		return `${open}${inlineBoxes.has( element ) ? content : content.trim()}</${tag}>`;
	}
	const childElements = [ ...element.children ];
	if ( childElements.length === 0 ) {
		const text = [ ...element.childNodes ].map( collapsedText ).join( " " ).trim();
		return `${open}${escapeHtml( text )}</${tag}>`;
	}
	const children = [ ...element.childNodes ].flatMap( ( child ) => {
		if ( child instanceof Element ) return [ htmlOf( child, depth + 1 ) ];
		const text = collapsedText( child );
		return text ? [ `${indentUnit.repeat( depth + 1 )}${escapeHtml( text )}` ] : [];
	} );
	return `${open}\n${children.join( "\n" )}\n${indent}</${tag}>`;
};

export const formatHtml = ( element: Element ) => htmlOf( element, 0 );

const pascalCase = ( text: string ) =>
	text
		.replace( /[^a-z\d]+/gi, " " )
		.trim()
		.split( " " )
		.map( ( word ) => word.charAt( 0 ).toUpperCase() + word.slice( 1 ).toLowerCase() )
		.join( "" );

const camelCase = ( name: string ) =>
	name.replace( /[-:]([a-z])/g, ( _, letter: string ) => letter.toUpperCase() );

const defaultValueTags = [ "input", "select", "textarea" ];
const jsxSpecialCharacters = /[{}<>&]/;

const reactNameOf = ( element: Element, name: string ) => {
	const lower = name.toLowerCase();
	if ( lower === "checked" && element.localName === "input" ) return "defaultChecked";
	if ( lower === "value" && defaultValueTags.includes( element.localName ) ) {
		return "defaultValue";
	}
	const known = reactAttributeNames[lower];
	if ( known ) return known;
	if ( name.startsWith( "aria-" ) || name.startsWith( "data-" ) ) return name;
	return element instanceof SVGElement ? camelCase( name ) : name;
};

const jsxText = ( text: string ) => {
	const collapsed = text.replace( /\s+/g, " " ).trim();
	if ( !collapsed ) return "";
	return jsxSpecialCharacters.test( collapsed ) ? `{${JSON.stringify( collapsed )}}` : collapsed;
};

const space = "{\" \"}";

const inlineJsxText = ( text: string ) => {
	if ( !text ) return "";
	if ( jsxSpecialCharacters.test( text ) ) return `{${JSON.stringify( text )}}`;
	const trimmed = text.trim();
	if ( !trimmed ) return space;
	return `${text.startsWith( " " ) ? space : ""}${trimmed}${text.endsWith( " " ) ? space : ""}`;
};

const lineBreak = /[\r\n]/;

const templateJsxText = ( text: string ) => {
	if ( !text ) return "";
	if ( !lineBreak.test( text ) && !jsxSpecialCharacters.test( text ) ) return text;
	return `{\`${
		text.replaceAll( "\\", "\\\\" ).replaceAll( "`", "\\`" ).replaceAll( "${", "\\${" )
	}\`}`;
};

const jsxStyle = ( value: string ) => {
	const entries = value
		.split( ";" )
		.map( ( part ) => part.trim() )
		.filter( Boolean )
		.map( ( part ) => {
			const colon = part.indexOf( ":" );
			const property = part.slice( 0, colon ).trim();
			const key = property.startsWith( "--" )
				? JSON.stringify( property )
				: property.replace( /-(\w)/g, ( _match, letter: string ) => letter.toUpperCase() );
			return `${key}: ${JSON.stringify( part.slice( colon + 1 ).trim() )}`;
		} );
	return `style={{ ${entries.join( ", " )} }}`;
};

const jsxAttributes = ( element: Element, isRoot: boolean ) =>
	[
		...[ ...element.attributes ].map( ( { name, value } ) =>
			name === "style"
				? jsxStyle( value )
				: isBareAttribute( element, name, value ?? "" )
				? reactNameOf( element, name )
				: `${reactNameOf( element, name )}=${JSON.stringify( value )}`
		),
		...( isRoot ? [ "{...props}" ] : [] )
	]
		.map( ( attribute ) => ` ${attribute}` )
		.join( "" );

const childWhitespace = ( child: Element, whitespace: Whitespace ): Whitespace =>
	whitespaceOf.get( child ) === "preserved" ? "preserved" : whitespace;

const inlineJsxChildren = ( element: Element, whitespace: Whitespace, trimsEdges: boolean ) => {
	const children = [ ...element.childNodes ];
	const last = children.length - 1;
	return children
		.map( ( child, index ) => {
			if ( child instanceof Element ) {
				return inlineJsxOf( child, childWhitespace( child, whitespace ) );
			}
			if ( child.nodeType !== Node.TEXT_NODE ) return "";
			const text = child.textContent ?? "";
			if ( whitespace === "preserved" ) return templateJsxText( text );
			const collapsed = text.replace( /\s+/g, " " );
			const trimmedStart = trimsEdges && index === 0 ? collapsed.trimStart() : collapsed;
			return inlineJsxText(
				trimsEdges && index === last ? trimmedStart.trimEnd() : trimmedStart
			);
		} )
		.join( "" );
};

const closedJsx = ( tag: string, attributes: string, content: string ) =>
	content ? `<${tag}${attributes}>${content}</${tag}>` : `<${tag}${attributes} />`;

const inlineJsxOf = ( element: Element, whitespace: Whitespace ): string => {
	const tag = element.localName;
	const content = voidElements.includes( tag )
		? ""
		: inlineJsxChildren( element, whitespace, false );
	return closedJsx( tag, jsxAttributes( element, false ), content );
};

const jsxOf = ( element: Element, depth: number, isRoot: boolean ): string => {
	const indent = indentUnit.repeat( depth );
	const tag = element.localName;
	const attributes = jsxAttributes( element, isRoot );
	const whitespace = whitespaceOf.get( element );
	if ( whitespace && !voidElements.includes( tag ) ) {
		const trimsEdges = whitespace === "inline" && !inlineBoxes.has( element );
		return `${indent}${
			closedJsx( tag, attributes, inlineJsxChildren( element, whitespace, trimsEdges ) )
		}`;
	}
	const children = [ ...element.childNodes ].flatMap( ( child ) => {
		if ( child instanceof Element ) return [ jsxOf( child, depth + 1, false ) ];
		const text = child.nodeType === Node.TEXT_NODE ? jsxText( child.textContent ?? "" ) : "";
		return text ? [ `${indentUnit.repeat( depth + 1 )}${text}` ] : [];
	} );
	if ( children.length === 0 || voidElements.includes( tag ) ) {
		return `${indent}<${tag}${attributes} />`;
	}
	return `${indent}<${tag}${attributes}>\n${children.join( "\n" )}\n${indent}</${tag}>`;
};

export const reactOf = ( markup: Element, name: string, kind: string ) => {
	const componentName = pascalCase( `${name} ${kind}` ).replace( /^\d/, "C$&" ) || "Component";
	return `export const ${componentName} = ( props ) => (\n${jsxOf( markup, 1, true )}\n);\n`;
};
