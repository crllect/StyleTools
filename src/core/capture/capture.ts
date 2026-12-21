import type { Anatomy, CaptureVersion, ComponentCapture, ComponentState, PartBox, StyleRule } from "../../shared/capture/components";
import { cleanCssOf, componentStates, isBaseRule, statesByStyle } from "../../shared/capture/components";
import type { MotionSource } from "../../shared/motion/motionSources";
import type { Token } from "../../shared/tokens/tokens";
import { fontFacesFor, keyframesByName, propertyRulesNamed } from "../../tools/rip/atRules";
import { guessName } from "../../tools/rip/categorize";
import { meaningfulDeclarations, settleTransitionsWithin } from "../../tools/rip/computed";
import type { Sandbox } from "../../tools/rip/sandbox";
import { createSandbox } from "../../tools/rip/sandbox";
import { describeElement } from "../elements/properties";
import { ownTransformShiftOf } from "../elements/transforms";
import { htmlElement } from "../html";
import { readableClassesOf, withoutBuildHash } from "../selectors/classNames";
import { blockCss } from "../styles/cssText";
import { overrideInlineStyle } from "../styles/inlineStyle";
import type { WalkedRule } from "../styles/styleSheets";
import { styleOf, walkStyleSheets } from "../styles/styleSheets";
import type { Authored } from "./css/authored";
import { declaresOutline, focusableSelector, suppressesOutline } from "./css/authored";
import { inheritControlFonts } from "./css/controlFonts";
import { hoistInherited } from "./css/hoist";
import type { ModifierMerge } from "./css/modifierVariables";
import { withModifierVariables } from "./css/modifierVariables";
import { createScopedAuthored, createScopedRules, scopesWithin } from "./css/scopedRules";
import { sizingOf } from "./css/sizing";
import { tailwindMarkupOf } from "./css/tailwind";
import { borderBoxScopedCss, positionIn, tidyDeclarations, trimmedOffsets, withoutBorderBox } from "./css/tidy";
import { createTokenizer, createVariableIndex, tidyColors } from "./css/tokenize";
import { partSelectorOf } from "./interaction/interactionScript";
import type { Stills } from "./liveMedia";
import { stillAssetsOf } from "./liveMedia";
import { controlPartRulesOf } from "./markup/controlParts";
import { flatChildNodesOf, flatChildrenOf, flatDescendantsOf, flatElementsOf, flatParentOf, flatTextOf, isCustomElement, isFlatWithin, plainTagOf } from "./markup/flatTree";
import { cleanMarkupOf, formatHtml, reactOf, unwrapBarePictures, unwrapBareSpans } from "./markup/markup";
import { externalSymbolsOf } from "./markup/svgParts";
import type { AnimationSource, AnimationTarget, KeyframeUser } from "./motion/animations";
import { animatedCustomPropertiesOf, captureAnimationsOf, cssAnimationSourcesOf, keyframeUsersOf, keyframeVariablesOf, recordedAnimationSourcesOf, registeredAnimatedProperties, scriptAnimationSourcesOf, scriptAnimationsOf, scriptDeclarationsOf, scriptKeyframesOf, withAnimationBase, withRegisteredVariables } from "./motion/animations";
import { ghostPartsOf } from "./motion/ghosts";
import { motionStylesOf } from "./motion/motionKeyframes";
import type { MotionRecording } from "./motion/motionRecording";
import { pointerFollowersOf, writePointerScript } from "./motion/pointerMotion";
import { canChangeState, enableWhileMeasuring, forcedStateCss, isHiddenBranch, liftDisabledRoot, revealedBranchesOf, withForcedState, withRevealed } from "./states/forceState";
import type { ForcedRead, RawStyle, StateLook, StateRead } from "./states/stateDeltas";
import { createStateDeltas, layoutContext, pseudoElements, rawStyleOf, sizeProperty } from "./states/stateDeltas";
import { findVariants } from "./states/variants";

type AnimatedBase = ( declarations: string[], pseudoElement: string ) => string[];

type Node = {
	element: Element;
	twin: Element;
	className: string;
	modifier?: string;
	isFixedWidth: boolean;
	isFixedHeight: boolean;
	tokenize: ( declaration: string ) => string;
	authored: Authored;
	animatedBase: AnimatedBase;
	authoredSizes: Set<string>;
	layoutInStates: ReadonlyMap<string, ReadonlySet<string>>;
};

type Measured = {
	base: string[];
	raw: string[];
	pseudoRules: StyleRule[];
	rawPseudoRules: StyleRule[];
	controlPartRules: StyleRule[];
	style: RawStyle;
	pseudoStyles: RawStyle[];
};

const maxNodes = 1000;
const maxParts = 8;
const unstyledElements = "script, style, link, meta, noscript, template, title";
const transparent = "rgba(0, 0, 0, 0)";

const propertyOf = ( declaration: string ) =>
	declaration.slice( 0, declaration.indexOf( ":" ) ).trim();

const slug = ( text: string ) =>
	text.toLowerCase().replace( /[^a-z\d]+/g, "-" ).replace( /^-|-$/g, "" ) || "component";

const inputNames: Record<string, string> = {
	range: "range",
	checkbox: "checkbox",
	radio: "radio",
	color: "color",
	file: "file"
};

const tagNames: Record<string, string> = {
	svg: "icon",
	img: "image",
	picture: "image",
	video: "video",
	canvas: "canvas",
	iframe: "frame",
	textarea: "textarea",
	select: "select",
	a: "link",
	ul: "list",
	ol: "list",
	li: "item",
	nav: "nav",
	header: "header",
	footer: "footer",
	label: "label",
	p: "text"
};

const partNameOf = ( element: Element ) => {
	const tag = element.localName;
	if ( element instanceof SVGElement && tag !== "svg" ) return "shape";
	if ( element instanceof HTMLInputElement ) return inputNames[element.type] ?? "input";
	if ( element instanceof HTMLButtonElement ) {
		return element.getAttribute( "role" ) === "switch" ? "switch" : "button";
	}
	if ( /^h[1-6]$/.test( tag ) ) return "title";
	if ( [ "span", "strong", "em", "b", "i", "small" ].includes( tag ) ) return "label";
	const named = tagNames[tag];
	if ( named ) return named;
	const style = getComputedStyle( element );
	return /flex/.test( style.display ) && !style.flexDirection.startsWith( "column" )
		? "row"
		: "part";
};

const escapeForPattern = ( text: string ) => text.replace( /[.*+?^${}()|[\]\\]/g, "\\$&" );

const pageNameOf = ( element: Element, rootPageClass: string | null ) => {
	const [ hashed ] = readableClassesOf( element );
	if ( !hashed ) return null;
	const first = withoutBuildHash( hashed );
	const withoutRoot = rootPageClass
		? first.replace( new RegExp( `^${escapeForPattern( rootPageClass )}(__|--|-|_)` ), "" )
		: first;
	const name = withoutRoot.toLowerCase().replace( /[^a-z\d]+/g, "-" ).replace( /^-|-$/g, "" );
	return name && name !== rootPageClass ? name : null;
};

const flatMatrix = /^matrix\(([^)]*)\)$/;

const scaleText = ( x: number, y: number ) => {
	if ( x === 1 && y === 1 ) return [];
	if ( x === y ) return [ `scale(${x})` ];
	if ( y === 1 ) return [ `scaleX(${x})` ];
	if ( x === 1 ) return [ `scaleY(${y})` ];
	return [ `scale(${x}, ${y})` ];
};

const transformText = ( value: string ) => {
	const numbers = flatMatrix.exec( value )?.[1]?.split( "," ).map( Number );
	if ( !numbers || numbers.length !== 6 || numbers.some( Number.isNaN ) ) return value;
	const [ a = 1, b = 0, c = 0, d = 1, x = 0, y = 0 ] = numbers;
	if ( b !== 0 || c !== 0 ) return value;
	const parts = [
		...( x !== 0 || y !== 0 ? [ `translate(${x}px, ${y}px)` ] : [] ),
		...scaleText( a, d )
	];
	return parts.length > 0 ? parts.join( " " ) : "none";
};

export const readable = ( declaration: string ) => {
	const property = propertyOf( declaration );
	const value = declaration.slice( declaration.indexOf( ":" ) + 1 ).replace( /;$/, "" ).trim();
	if ( property === "transform" ) return `transform: ${transformText( value )};`;
	return `${property}: ${tidyColors( value )};`;
};

const layoutParentOf = ( element: Element ) => {
	let parent = flatParentOf( element );
	while ( parent && getComputedStyle( parent ).display === "contents" ) {
		parent = flatParentOf( parent );
	}
	return parent;
};

const authoredDisplayOf = ( root: Element, rules: WalkedRule[], defaultDisplay: string ) => {
	const parent = layoutParentOf( root );
	if ( !parent || !/flex|grid/.test( getComputedStyle( parent ).display ) ) return null;
	const displays = rules.flatMap( ( { rule, selector } ) => {
		const display = styleOf( rule )?.getPropertyValue( "display" ) ?? "";
		if ( !display || selector === null ) return [];
		try {
			return root.matches( selector ) ? [ display ] : [];
		} catch {
			return [];
		}
	} );
	const authored = displays.at( -1 ) ?? ( defaultDisplay === "inline" ? null : defaultDisplay );
	return authored?.startsWith( "inline" ) ? authored : null;
};

const withAuthoredDisplay = (
	declarations: string[],
	authoredDisplay: string,
	defaultDisplay: string
) => declarations.flatMap( ( declaration ) => {
	if ( propertyOf( declaration ) !== "display" ) return [ declaration ];
	return authoredDisplay === defaultDisplay ? [] : [ `display: ${authoredDisplay};` ];
} );

const attributeWins = ( { element, authored }: Node, property: string ) =>
	element instanceof SVGElement
	&& element.hasAttribute( property )
	&& !authored.has( element, property );

const isRootLevel = ( declaration: string, node: Node, isRoot: boolean ) => {
	const property = propertyOf( declaration );
	if ( property.startsWith( "--" ) ) return false;
	if ( attributeWins( node, property ) ) return false;
	if ( isRoot && property === "position" ) return true;
	if ( isRoot && layoutContext.test( property ) ) return false;
	if ( sizeProperty.test( property ) ) return node.authoredSizes.has( property );
	return true;
};

const backdropOf = ( root: Element ) => {
	for ( let current = flatParentOf( root ); current; current = flatParentOf( current ) ) {
		const color = getComputedStyle( current ).backgroundColor;
		if ( color !== transparent ) return color;
	}
	return "#ffffff";
};

const buttonLike = ( element: Element ) =>
	element instanceof HTMLButtonElement
	|| ( element instanceof HTMLInputElement
		&& [ "button", "submit", "reset" ].includes( element.type ) );

const isNativeAppearance = ( declaration: string, element: Element ) =>
	buttonLike( element ) && /^appearance:\s*button;?$/.test( declaration.trim() );

const hiddenUntilState = ( declarations: string[] ) => [
	...declarations.filter( ( declaration ) => propertyOf( declaration ) !== "display" ),
	"display: none;"
];

const withoutUnstyledClasses = ( markup: Element, styled: Set<string> ) => {
	for ( const element of [ markup, ...markup.querySelectorAll( "[class]" ) ] ) {
		const kept = ( element.getAttribute( "class" ) ?? "" )
			.split( /\s+/ )
			.filter( ( className ) => styled.has( className ) );
		if ( kept.length > 0 ) element.setAttribute( "class", kept.join( " " ) );
		else element.removeAttribute( "class" );
	}
};

const maxCalcOffset = 64;

const hundredths = ( value: number ) => Math.round( value * 100 ) / 100;

const roundedPercent = ( part: number, whole: number ) => {
	const percent = ( part / whole ) * 100;
	const whole100 = Math.round( percent );
	return Math.abs( percent - whole100 ) < 0.05
		? `${whole100}%`
		: `${Math.round( percent * 10 ) / 10}%`;
};

const pixelsIn = ( declaration: string, property: string ) => {
	const match = new RegExp( `^${property}:\\s*(-?[\\d.]+)px;?$` ).exec( declaration.trim() );
	return match ? Number( match[1] ) : null;
};

const contentWidthOf = ( element: Element ) => {
	const style = getComputedStyle( element );
	return element.clientWidth - parseFloat( style.paddingLeft ) - parseFloat( style.paddingRight );
};

const isBlockLevel = ( display: string ) =>
	!display.startsWith( "inline" ) && display !== "contents";

const absoluteLength = /^(-?[\d.]+(px|r?em)|0)$/;
const unresolvedFunction = /\b(var|env|attr)\(/;

const intrinsicSize = /^(min-content|max-content|fit-content)$/;

const isRelativeLength = ( value: string ) =>
	( value.includes( "%" ) || intrinsicSize.test( value ) ) && !unresolvedFunction.test( value );

const authoredLength = ( property: string, value: string, pixels: string ) => {
	if ( absoluteLength.test( value ) ) return pixels;
	if ( isRelativeLength( value ) ) return `${property}: ${value};`;
	return null;
};

const relativeWidth = ( declaration: string, element: Element, authored: Authored ) => {
	const width = pixelsIn( declaration, "width" );
	const parent = flatParentOf( element );
	if ( width === null || !parent ) return declaration;
	const authoredWidth = authoredLength(
		"width",
		authored.declared( element ).get( "width" ) ?? "",
		declaration
	);
	if ( authoredWidth ) return authoredWidth;
	const style = getComputedStyle( element );
	const parentStyle = getComputedStyle( parent );
	if ( style.position === "absolute" ) {
		const container = element instanceof HTMLElement ? element.offsetParent : null;
		const whole = container?.clientWidth ?? 0;
		return whole > 0 ? `width: ${roundedPercent( width, whole )};` : declaration;
	}
	if ( style.position === "fixed" ) return declaration;
	if (
		/flex|grid/.test( parentStyle.display ) && !parentStyle.flexDirection.startsWith( "column" )
	) {
		return declaration;
	}
	const available = contentWidthOf( parent );
	if ( available <= 0 ) return declaration;
	const difference = Math.round( ( width - available ) * 100 ) / 100;
	if ( Math.abs( difference ) < 0.05 ) return isBlockLevel( style.display ) ? "" : "width: 100%;";
	if (
		Math.abs( difference ) <= maxCalcOffset
		&& Number.isInteger( Math.round( difference * 20 ) / 20 )
	) {
		return `width: calc(100% ${difference > 0 ? "+" : "-"} ${
			Math.abs( Math.round( difference ) )
		}px);`;
	}
	return declaration;
};

const relativeHeight = ( declaration: string, element: Element, authored: Authored ) => {
	if ( pixelsIn( declaration, "height" ) === null ) return declaration;
	const height = authored.declared( element ).get( "height" ) ?? "";
	return isRelativeLength( height ) ? `height: ${height};` : declaration;
};

const relativeSize = ( declaration: string, element: Element, authored: Authored ) =>
	relativeHeight( relativeWidth( declaration, element, authored ), element, authored );

const relativePseudoOffsets = (
	declarations: string[],
	element: Element,
	pseudoElement: string,
	authored: Authored
) => {
	const isAbsolute = declarations.some( ( declaration ) =>
		/^position:\s*absolute/.test( declaration.trim() )
	);
	const whole = element.clientWidth;
	if ( !isAbsolute || whole <= 0 || getComputedStyle( element ).position === "static" ) {
		return declarations;
	}
	const declared = authored.declared( element, pseudoElement );
	return declarations.map( ( declaration ) => {
		for ( const property of [ "width", "left", "right" ] ) {
			const pixels = pixelsIn( declaration, property );
			if ( pixels === null ) continue;
			return authoredLength( property, declared.get( property ) ?? "", declaration )
				?? `${property}: ${roundedPercent( pixels, whole )};`;
		}
		return declaration;
	} );
};

const offsetSides = [ "top", "right", "bottom", "left" ];

const authoredSidesOf = ( authored: Authored, element: Element, pseudoElement = "" ) => {
	if ( !authored.isComplete || !authored.has( element, "position", pseudoElement ) ) return;
	const declared = authored.declared( element, pseudoElement );
	return new Set(
		offsetSides.filter( ( side ) =>
			authored.has( element, side, pseudoElement ) && declared.get( side ) !== "auto"
		)
	);
};

const withAuthoredPseudoSizes = ( declarations: string[], node: Node, pseudoElement: string ) =>
	node.authored.isComplete
		? declarations.filter( ( declaration ) => {
			const property = propertyOf( declaration );
			return !sizeProperty.test( property )
				|| node.authored.has( node.element, property, pseudoElement );
		} )
		: declarations;

const withAuthoredOffsets = ( declarations: string[], node: Node ) => {
	const sides = authoredSidesOf( node.authored, node.element );
	return sides ? trimmedOffsets( declarations, positionIn( declarations ), sides ) : declarations;
};

const blockifiedDisplays = [ "inline", "inline-block", "block" ];
const gapProperties = [ "gap", "row-gap", "column-gap" ];
const wrapProperties = [ "white-space", "white-space-collapse", "text-wrap", "text-wrap-mode" ];
const offsetProperties = [ "inset", "top", "right", "bottom", "left", "z-index" ];

const isFlexOrGridItem = ( element: Element ) => {
	const parent = flatParentOf( element );
	return parent !== null && /flex|grid/.test( getComputedStyle( parent ).display );
};

const inFlowChildCount = ( element: Element ) =>
	flatChildNodesOf( element )
		.filter( ( child ) => {
			if ( child.nodeType === Node.TEXT_NODE ) {
				return ( child.textContent ?? "" ).trim() !== "";
			}
			if ( !( child instanceof Element ) ) return false;
			const style = getComputedStyle( child );
			return style.display !== "none" && ![ "absolute", "fixed" ].includes( style.position );
		} )
		.length;

const hasText = ( element: Element ) =>
	flatTextOf( element ).trim() !== ""
	|| flatElementsOf( element ).some( ( part ) => part.matches( "input, textarea" ) );

const overlaps = ( a: DOMRect, b: DOMRect ) =>
	a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

const containingBlockOf = ( element: Element ) => {
	if ( element instanceof HTMLElement ) return element.offsetParent;
	for ( let ancestor = flatParentOf( element ); ancestor; ancestor = flatParentOf( ancestor ) ) {
		const style = getComputedStyle( ancestor );
		if ( style.position !== "static" || style.transform !== "none" ) return ancestor;
	}
	return null;
};

const anchorsDescendants = ( element: Element ) =>
	[ "::before", "::after" ].some( ( pseudoElement ) =>
		getComputedStyle( element, pseudoElement ).position === "absolute"
	)
	|| flatDescendantsOf( element ).some( ( descendant ) =>
		getComputedStyle( descendant ).position === "absolute"
		&& containingBlockOf( descendant ) === element
	);

const siblingsOf = ( element: Element ) => {
	const parent = flatParentOf( element );
	return parent ? flatChildrenOf( parent ) : [];
};

const anchorsSomething = ( element: Element ) =>
	anchorsDescendants( element )
	|| siblingsOf( element ).some( ( sibling ) =>
		sibling !== element
		&& overlaps( sibling.getBoundingClientRect(), element.getBoundingClientRect() )
	);

const withoutNoOps = ( declarations: string[], element: Element, defaultDisplay: string ) => {
	const has = ( properties: string[] ) =>
		declarations.some( ( declaration ) => properties.includes( propertyOf( declaration ) ) );
	return declarations.filter( ( declaration ) => {
		const property = propertyOf( declaration );
		const value = declaration
			.slice( declaration.indexOf( ":" ) + 1 )
			.replace( /;$/, "" )
			.trim();
		if ( property === "display" && value === "block" ) {
			return !( isFlexOrGridItem( element )
				&& blockifiedDisplays.includes( defaultDisplay ) );
		}
		if ( gapProperties.includes( property ) ) return inFlowChildCount( element ) >= 2;
		if ( wrapProperties.includes( property ) ) return hasText( element );
		if ( property === "position" && value === "relative" ) {
			return has( offsetProperties ) || anchorsSomething( element );
		}
		return true;
	} );
};

const rootPosition = ( declaration: string, root: Element ) => {
	if ( propertyOf( declaration ) !== "position" || declaration.includes( "relative" ) ) {
		return declaration;
	}
	return anchorsDescendants( root ) ? "position: relative;" : "";
};

const baseDeclarationsOf = (
	node: Node,
	root: Element,
	sandbox: Sandbox,
	optimize: boolean
) => {
	const { element } = node;
	const isRoot = element === root;
	const style = getComputedStyle( element );
	const parent = isRoot ? null : flatParentOf( element );
	const parentStyle = parent ? getComputedStyle( parent ) : null;
	const defaults = sandbox.defaultsFor( node.twin );
	const declarations = node
		.animatedBase(
			meaningfulDeclarations( style, defaults, parentStyle, sandbox, element ),
			""
		)
		.filter( ( declaration ) => isRootLevel( declaration, node, isRoot ) )
		.filter( ( declaration ) => !isNativeAppearance( declaration, element ) )
		.map( ( declaration ) => isRoot ? rootPosition( declaration, root ) : declaration )
		.map( ( declaration ) =>
			optimize && !isRoot ? relativeSize( declaration, element, node.authored ) : declaration
		)
		.filter( Boolean )
		.map( readable )
		.map( node.tokenize );
	return optimize && !isRoot
		? withoutNoOps(
			withAuthoredOffsets( declarations, node ),
			element,
			defaults.get( "display" ) ?? "inline"
		)
		: declarations;
};

const pseudoRulesOf = ( node: Node, sandbox: Sandbox, optimize: boolean ): StyleRule[] => {
	const style = getComputedStyle( node.element );
	const inlineDefaults = sandbox.defaultsFor( htmlElement( "span" ) );
	return pseudoElements.flatMap( ( pseudoElement ) => {
		const pseudoStyle = getComputedStyle( node.element, pseudoElement );
		if ( [ "none", "normal" ].includes( pseudoStyle.content ) ) return [];
		const declarations = node
			.animatedBase(
				meaningfulDeclarations( pseudoStyle, inlineDefaults, style, sandbox ),
				pseudoElement
			)
			.filter( ( declaration ) => propertyOf( declaration ) !== "content" )
			.map( readable )
			.map( node.tokenize );
		const all = [ `content: ${pseudoStyle.content};`, ...declarations ];
		return [ {
			state: "default",
			className: node.className,
			pseudoElement,
			declarations: optimize
				? relativePseudoOffsets(
					tidyDeclarations(
						withAuthoredPseudoSizes( all, node, pseudoElement ),
						authoredSidesOf( node.authored, node.element, pseudoElement )
					),
					node.element,
					pseudoElement,
					node.authored
				)
				: all
		} ];
	} );
};

const authoredSizeProperties = [
	"width",
	"height",
	"min-width",
	"min-height",
	"max-width",
	"max-height"
];

const authoredSizesOf = ( authored: Authored, element: Element ) => {
	const sizes = new Set(
		authoredSizeProperties.filter( ( property ) => authored.has( element, property ) )
	);
	if ( element instanceof SVGSVGElement || element instanceof HTMLImageElement ) {
		[ "width", "height" ].forEach( ( attribute ) => {
			if ( element.hasAttribute( attribute ) ) sizes.add( attribute );
		} );
	}
	return sizes;
};

const attributeVariable = /var\(\s*(--[\w-]+)/g;

const attributeVariablesOf = ( root: Element ) => {
	const values = new Map<string, string>();
	for ( const element of flatElementsOf( root ) ) {
		if ( !( element instanceof SVGElement ) ) continue;
		for ( const { value } of element.attributes ) {
			for ( const [ , name ] of ( value ?? "" ).matchAll( attributeVariable ) ) {
				const resolved = name && !values.has( name )
					? ( getComputedStyle( element ).getPropertyValue( name ) ?? "" ).trim()
					: "";
				if ( name && resolved ) values.set( name, resolved );
			}
		}
	}
	return [ ...values ].map( ( [ name, value ] ) => `${name}: ${value};` );
};

const isRendered = ( element: Element ) => element.getClientRects().length > 0;

const frameOf = ( root: Element, authoredSizes: Set<string> ) => {
	if ( !( root instanceof HTMLElement ) ) return undefined;
	const style = getComputedStyle( root );
	const parent = flatParentOf( root );
	const parentStyle = parent ? getComputedStyle( parent ) : null;
	const fromContext = ( axis: "width" | "height" ) =>
		!authoredSizes.has( axis ) && sizingOf( root, style, parentStyle, axis ) !== "Hug"
			? parseFloat( style.getPropertyValue( axis ) ) || null
			: null;
	return { width: fromContext( "width" ), height: fromContext( "height" ) };
};

const hugTolerance = 0.5;

const hugsContent = ( root: Element ) => {
	if ( !( root instanceof HTMLElement || root instanceof SVGElement ) ) return false;
	const width = root.getBoundingClientRect().width;
	const restore = overrideInlineStyle( root, { transition: "none", width: "max-content" } );
	const natural = root.getBoundingClientRect().width;
	restore();
	return Math.abs( natural - width ) < hugTolerance;
};

const rootPageClassOf = ( root: Element ) =>
	readableClassesOf( root ).map( withoutBuildHash )[0]?.toLowerCase() ?? null;

export const baseNameOf = ( element: Element, rootPageClass: string | null ) =>
	element.localName === "svg"
		? "icon"
		: pageNameOf( element, rootPageClass ) ?? partNameOf( element );

const isStillImage = ( element: Element, stills: Stills ) =>
	stills.has( element )
	&& ( element instanceof HTMLCanvasElement || element instanceof HTMLIFrameElement );

const defaultsTwinOf = ( element: Element, stills: Stills ): Element => {
	if ( isStillImage( element, stills ) ) return htmlElement( "img" );
	if ( isCustomElement( element ) ) return htmlElement( plainTagOf( element ) );
	return element;
};

type NodeSources = {
	root: Element;
	elements: Element[];
	rootClass: string;
	tokenizeFor: ( element: Element ) => ( declaration: string ) => string;
	animatedBaseFor: ( element: Element ) => AnimatedBase;
	authored: Authored;
	stills: Stills;
};

const nodesOf = (
	{ root, elements: all, rootClass, tokenizeFor, animatedBaseFor, authored, stills }: NodeSources
) => {
	const elements = all
		.filter( ( element ) =>
			!element.matches( unstyledElements )
			&& ( element === root || isRendered( element ) || isHiddenBranch( element ) )
		)
		.slice( 0, maxNodes );
	const usedNames = new Map<string, number>();
	const rootPageClass = rootPageClassOf( root );
	return elements.map( ( element ): Node => {
		const style = getComputedStyle( element );
		const parent = flatParentOf( element );
		const parentStyle = parent ? getComputedStyle( parent ) : null;
		const base = isStillImage( element, stills )
			? "image"
			: baseNameOf( element, rootPageClass );
		const count = ( usedNames.get( base ) ?? 0 ) + 1;
		usedNames.set( base, count );
		return {
			element,
			twin: defaultsTwinOf( element, stills ),
			className: element === root
				? rootClass
				: `${rootClass}__${base}${count > 1 ? `-${count}` : ""}`,
			isFixedWidth: sizingOf( element, style, parentStyle, "width" ) === "Fixed",
			isFixedHeight: sizingOf( element, style, parentStyle, "height" ) === "Fixed",
			tokenize: tokenizeFor( element ),
			authored,
			animatedBase: animatedBaseFor( element ),
			authoredSizes: authoredSizesOf( authored, element ),
			layoutInStates: authored.stateDeclared( element )
		};
	} );
};

const shareClasses = ( nodes: Node[], declarationsByNode: string[][] ) => {
	const classByStyle = new Map<string, string>();
	return nodes.map( ( node, index ) => {
		if ( index === 0 ) return node;
		const key = JSON.stringify( [ node.element.localName, declarationsByNode[index] ] );
		const shared = classByStyle.get( key );
		if ( shared ) return { ...node, className: shared };
		classByStyle.set( key, node.className );
		return node;
	} );
};

const overriddenAttributes = [ "width", "height", "fill", "stroke" ];

const attributesOverriddenBy = ( rules: StyleRule[] ) => {
	const declared = new Map<string, Set<string>>();
	for ( const rule of rules.filter( isBaseRule ) ) {
		const properties = declared.get( rule.className ) ?? new Set<string>();
		rule.declarations.forEach( ( declaration ) => properties.add( propertyOf( declaration ) ) );
		declared.set( rule.className, properties );
	}
	return ( element: Element, classNames: string[] ) =>
		element instanceof SVGElement
			? overriddenAttributes.filter( ( attribute ) =>
				element.hasAttribute( attribute )
				&& classNames.some( ( className ) => declared.get( className )?.has( attribute ) )
			)
			: [];
};

const maxModifierDifferences = 3;
const maxModifierShare = 0.3;

type StyleEntries = Map<string, string>;

const entryKey = ( pseudoElement: string, declaration: string ) =>
	`${pseudoElement}|${propertyOf( declaration )}`;

type SidesOf = ( pseudoElement: string ) => ReadonlySet<string> | undefined;

const entriesOf = ( base: string[], pseudoRules: StyleRule[], sidesOf: SidesOf ): StyleEntries =>
	new Map( [
		...tidyDeclarations( base, sidesOf( "" ) ).map( ( declaration ) =>
			[ entryKey( "", declaration ), declaration ] as const
		),
		...pseudoRules.flatMap( ( rule ) =>
			tidyDeclarations( rule.declarations, sidesOf( rule.pseudoElement ) ).map( (
				declaration
			) => [ entryKey( rule.pseudoElement, declaration ), declaration ] as const )
		)
	] );

const pseudoSetOf = ( entries: StyleEntries ) =>
	[ ...new Set( [ ...entries.keys() ].map( ( key ) => key.split( "|" )[0] ) ) ].sort().join(
		" "
	);

const differencesOf = ( base: StyleEntries, other: StyleEntries ) => {
	const keys = new Set( [ ...base.keys(), ...other.keys() ] );
	return {
		changed: [ ...keys ].filter( ( key ) => base.get( key ) !== other.get( key ) ),
		total: keys.size
	};
};

const currentValueOf = ( element: Element, key: string ) => {
	const [ pseudoElement = "", property = "" ] = key.split( "|" );
	const value = getComputedStyle( element, pseudoElement || undefined ).getPropertyValue(
		property
	);
	return `${property}: ${value};`;
};

type Merge = ModifierMerge;

const mergeLookAlikes = (
	nodes: Node[],
	entriesByNode: StyleEntries[],
	behaviorKeys: string[]
) => {
	const representatives: { node: Node; entries: StyleEntries; behavior: string }[] = [];
	const merges = new Map<string, Merge>();
	const modifierCounts = new Map<string, number>();
	nodes.forEach( ( node, index ) => {
		const entries = entriesByNode[index];
		const behavior = behaviorKeys[index] ?? "";
		if ( !entries ) return;
		const isKnown = merges.has( node.className )
			|| representatives.some( ( known ) => known.node.className === node.className );
		if ( isKnown ) return;
		if ( index === 0 ) {
			representatives.push( { node, entries, behavior } );
			return;
		}
		const match = representatives.find( ( known ) => {
			if ( known.node === nodes[0] ) return false;
			if ( known.node.element.localName !== node.element.localName ) return false;
			if ( known.behavior !== behavior ) return false;
			if ( pseudoSetOf( known.entries ) !== pseudoSetOf( entries ) ) return false;
			const { changed, total } = differencesOf( known.entries, entries );
			return changed.length > 0
				&& changed.length <= maxModifierDifferences
				&& changed.length <= total * maxModifierShare;
		} );
		if ( !match ) {
			representatives.push( { node, entries, behavior } );
			return;
		}
		const count = ( modifierCounts.get( match.node.className ) ?? 1 ) + 1;
		modifierCounts.set( match.node.className, count );
		const modifier = `${match.node.className}--${count}`;
		const byPseudoElement = new Map<string, string[]>();
		const changedEntries = new Map<string, string>();
		for ( const key of differencesOf( match.entries, entries ).changed ) {
			const pseudoElement = key.split( "|" )[0] ?? "";
			const declaration = entries.get( key ) ?? currentValueOf( node.element, key );
			changedEntries.set( key, declaration );
			byPseudoElement.set( pseudoElement, [
				...byPseudoElement.get( pseudoElement ) ?? [],
				declaration
			] );
		}
		merges.set( node.className, {
			base: match.node.className,
			modifier,
			baseEntries: match.entries,
			changedEntries,
			rules: [ ...byPseudoElement ].map( ( [ pseudoElement, declarations ] ) => ( {
				state: "default",
				className: modifier,
				pseudoElement,
				declarations
			} ) )
		} );
	} );
	return merges;
};

const anatomyOf = ( root: Element, nodes: Node[] ): Anatomy => {
	const style = getComputedStyle( root );
	const box = root.getBoundingClientRect();
	const pixels = ( value: string ) => parseFloat( value ) || 0;
	const parts: PartBox[] = nodes
		.slice( 1 )
		.filter( ( { element } ) => flatParentOf( element ) === root )
		.slice( 0, maxParts )
		.map( ( { element, className } ) => {
			const rect = element.getBoundingClientRect();
			return {
				name: className.split( "__" )[1] ?? className,
				className,
				left: rect.left - box.left,
				top: rect.top - box.top,
				width: rect.width,
				height: rect.height
			};
		} )
		.filter( ( part ) => part.width > 0 && part.height > 0 );
	const isLaidOut = /flex|grid/.test( style.display );
	return {
		width: box.width,
		height: box.height,
		padding: {
			top: pixels( style.paddingTop ),
			right: pixels( style.paddingRight ),
			bottom: pixels( style.paddingBottom ),
			left: pixels( style.paddingLeft )
		},
		gap: isLaidOut ? pixels( style.columnGap ) || pixels( style.rowGap ) : null,
		radius: pixels( style.borderTopLeftRadius ),
		parts
	};
};

const animationTargetsOf = (
	elements: Element[],
	mains: RawStyle[],
	pseudos: RawStyle[][]
): AnimationTarget[] =>
	elements.flatMap( ( element, index ) => [
		{ element, pseudoElement: "", style: mains[index] ?? new Map() },
		...pseudoElements.map( ( pseudoElement, pseudoIndex ) => ( {
			element,
			pseudoElement,
			style: pseudos[index]?.[pseudoIndex] ?? new Map()
		} ) )
	] );

export type CaptureOptions = {
	shadowRoot: ShadowRoot;
	tokens: Token[];
	recording?: MotionRecording | null;
	motionSources?: MotionSource[];
	stills?: Stills;
};

export type CaptureParts = {
	root: Element;
	rootClass: string;
	classOf: ReadonlyMap<Element, string>;
	usedClassNames: ReadonlySet<string>;
	baseNameOf: ( element: Element ) => string;
};

export type CapturedWithParts = { capture: ComponentCapture; parts: CaptureParts };

const drivenPropertiesOf = <Target>( followers: { target: Target; properties: string[] }[] ) => {
	const driven = new Map<Target, Set<string>>();
	for ( const { target, properties } of followers ) {
		const known = driven.get( target ) ?? new Set<string>();
		properties.forEach( ( property ) => known.add( property ) );
		driven.set( target, known );
	}
	return driven;
};

export const captureComponent = async ( root: Element, options: CaptureOptions ) =>
	( await captureComponentWithParts( root, options ) ).capture;

const restoresOf = ( root: Element, recording: MotionRecording | null ) => {
	if ( !recording ) return [];
	const targets = new Set( flatElementsOf( root ) );
	const followers = pointerFollowersOf(
		recording.tracks,
		recording.pointerFrames,
		( element ) => element === root
	)
		.filter( ( { target } ) => targets.has( target ) );
	const valuesByTarget = new Map<Element, Record<string, string>>();
	for ( const { target, properties } of followers ) {
		const tracks = recording.tracks.get( target );
		if ( !tracks ) continue;
		const values = valuesByTarget.get( target ) ?? {};
		for ( const property of properties ) {
			const value = tracks.get( property )?.[0]?.value;
			if ( value ) values[property] = value;
		}
		if ( Object.keys( values ).length > 0 ) valuesByTarget.set( target, values );
	}
	return [ ...valuesByTarget ].map( ( [ target, values ] ) =>
		overrideInlineStyle( target, values )
	);
};

export const captureComponentWithParts = async (
	root: Element,
	options: CaptureOptions
): Promise<CapturedWithParts> => {
	const restores = restoresOf( root, options.recording ?? null );
	if ( restores.length > 0 ) settleTransitionsWithin( root );
	try {
		return await capturePreparedComponent( root, options );
	} finally {
		restores.forEach( ( restore ) => restore() );
		if ( restores.length > 0 ) settleTransitionsWithin( root );
	}
};

const capturePreparedComponent = async (
	root: Element,
	{ shadowRoot, tokens, recording = null, motionSources = [], stills = new Map() }: CaptureOptions
): Promise<CapturedWithParts> => {
	settleTransitionsWithin( root );
	const elements = flatElementsOf( root );
	const [ walk, external ] = await Promise.all( [
		walkStyleSheets(),
		externalSymbolsOf( root )
	] );
	const scopes = scopesWithin( elements );
	const rules = walk.rules.filter( ( walked ) => scopes.has( walked.root ) );
	const rulesFor = createScopedRules( rules );
	const authored = createScopedAuthored( rulesFor, walk.unreadableSheets.length === 0 );
	const forcedCss = forcedStateCss( root, walk );
	const properties = describeElement( root );
	const rootClass = slug(
		readableClassesOf( root ).map( withoutBuildHash )[0]
			?? ( properties.kind === "Rectangle" ? "box" : properties.kind )
	);
	const sandbox = createSandbox( shadowRoot );
	const tokenizer = createTokenizer( tokens, shadowRoot, root );
	const variablesOf = createVariableIndex( rulesFor );
	const tokenizeFor = ( element: Element ) =>
		tokenizer.forElement( element, variablesOf( element ) );
	const registered = registeredAnimatedProperties( elements, rules );
	const animatedBaseFor = ( element: Element ): AnimatedBase => ( declarations, pseudoElement ) =>
		withRegisteredVariables(
			withAnimationBase( declarations, element, pseudoElement, authored ),
			element,
			pseudoElement,
			variablesOf( element ).templates,
			registered
		);
	const scripted = recording ? [] : scriptAnimationsOf( root, new Set( elements ), rootClass );
	const scriptDeclarations = scriptDeclarationsOf( scripted );
	const stillAssets = stillAssetsOf( stills );
	const canBeDisabled = "disabled" in root;
	let restoreDisabled = () => {};
	const rootLift = liftDisabledRoot( root );

	try {
		const inlineDefaults = sandbox.defaultsFor( htmlElement( "span" ) );
		const lookOf = ( element: Element ): StateLook => ( {
			main: rawStyleOf( element ),
			pseudo: pseudoElements.map( ( pseudoElement ) => {
				const style = getComputedStyle( element, pseudoElement );
				return {
					raw: rawStyleOf( element, pseudoElement ),
					appears: [ "none", "normal" ].includes( style.content )
						? null
						: meaningfulDeclarations(
							style,
							inlineDefaults,
							getComputedStyle( element ),
							sandbox
						)
				};
			} )
		} );
		const forcedStates = componentStates.filter( ( state ) =>
			state !== "default" && canChangeState( forcedCss, state )
		);
		const revealed = revealedBranchesOf( root, forcedStates, forcedCss );
		const disabledParts = elements.filter( ( element ) =>
			element !== root && element.matches( "[disabled]:disabled" )
		);
		const disabledLooks = withRevealed(
			root,
			revealed,
			() => new Map( disabledParts.map( ( element ) => [ element, lookOf( element ) ] ) )
		);
		restoreDisabled = enableWhileMeasuring( root, disabledParts );
		const initialNodes = withRevealed(
			root,
			revealed,
			() =>
				nodesOf( {
					root,
					elements,
					rootClass,
					tokenizeFor,
					animatedBaseFor,
					authored,
					stills: stillAssets.pathOf
				} )
		);
		const rootDefaultDisplay = sandbox
			.defaultsFor( defaultsTwinOf( root, stillAssets.pathOf ) )
			.get( "display" ) ?? "inline";
		const authoredDisplay = authoredDisplayOf( root, rulesFor( root ), rootDefaultDisplay );
		const withOutlineReset = ( declarations: string[], element: Element ) =>
			suppressesOutline( authored, element )
				&& !declarations.some( ( declaration ) =>
					propertyOf( declaration ).startsWith( "outline" )
				)
				? [ ...declarations, "outline: none;" ]
				: declarations;
		const declarationsFor = ( node: Node, index: number, optimize: boolean ) => {
			const declarations = baseDeclarationsOf( node, root, sandbox, optimize );
			return withOutlineReset(
				index === 0 && authoredDisplay
					? withAuthoredDisplay( declarations, authoredDisplay, rootDefaultDisplay )
					: declarations,
				node.element
			);
		};
		const measure = ( node: Node, index: number ): Measured => {
			const style = rawStyleOf( node.element );
			const pseudoStyles = pseudoElements.map( ( pseudoElement ) =>
				rawStyleOf( node.element, pseudoElement )
			);
			if ( style.get( "display" ) === "none" ) {
				return {
					base: [ "display: none;" ],
					raw: [ "display: none;" ],
					pseudoRules: [],
					rawPseudoRules: [],
					controlPartRules: [],
					style,
					pseudoStyles
				};
			}
			const scriptedAnimation = scriptDeclarations.get( node.element );
			const withScripted = ( declarations: string[] ) =>
				scriptedAnimation ? [ ...declarations, scriptedAnimation ] : declarations;
			return {
				base: withScripted( declarationsFor( node, index, true ) ),
				raw: withScripted( declarationsFor( node, index, false ) ),
				pseudoRules: pseudoRulesOf( node, sandbox, true ),
				rawPseudoRules: pseudoRulesOf( node, sandbox, false ),
				controlPartRules: controlPartRulesOf(
					node.element,
					node.className,
					rulesFor( node.element )
				),
				style,
				pseudoStyles
			};
		};
		const hiddenAbove = initialNodes.map( ( { element } ) =>
			[ ...revealed.keys() ].filter( ( top ) =>
				top !== element && isFlatWithin( top, element )
			)
		);
		const measuredInBranches = withRevealed( root, revealed, () =>
			new Map(
				initialNodes.flatMap( ( node, index ) =>
					revealed.has( node.element ) || ( hiddenAbove[index] ?? [] ).length > 0
						? [ [ node.element, measure( node, index ) ] as const ]
						: []
				)
			) );
		const measured = initialNodes.map( ( node, index ): Measured => {
			const inBranch = measuredInBranches.get( node.element );
			if ( !inBranch ) return measure( node, index );
			return revealed.has( node.element )
				? {
					...inBranch,
					base: hiddenUntilState( inBranch.base ),
					raw: hiddenUntilState( inBranch.raw )
				}
				: inBranch;
		} );
		const defaultStyles = measured.map( ( { style } ) => style );
		const defaultPseudoStyles = measured.map( ( { pseudoStyles } ) => pseudoStyles );

		const animationNames = new Set<string>();
		const noteAnimations = ( style: RawStyle ) =>
			( style.get( "animation-name" ) ?? "none" )
				.split( "," )
				.map( ( name ) => name.trim() )
				.filter( ( name ) => name && name !== "none" )
				.forEach( ( name ) => animationNames.add( name ) );
		[ ...defaultStyles, ...defaultPseudoStyles.flat() ].forEach( noteAnimations );

		const readState = ( { element }: Node, index: number ): StateRead => ( {
			...lookOf( element ),
			isInsideHidden: [
				...hiddenAbove[index] ?? [],
				...( revealed.has( element ) ? [ element ] : [] )
			]
				.some( ( top ) => getComputedStyle( top ).display === "none" )
		} );
		const forcedStyles: ForcedRead[] = forcedStates.map( ( state ) => ( {
			state,
			styles: withForcedState( root, state, forcedCss, () => initialNodes.map( readState ) )
		} ) );
		forcedStyles.forEach( ( { styles } ) =>
			styles.forEach( ( { main, pseudo } ) => {
				noteAnimations( main );
				pseudo.forEach( ( { raw } ) => noteAnimations( raw ) );
			} )
		);
		const stateDeltas = createStateDeltas( {
			root,
			nodes: initialNodes,
			defaultStyles,
			defaultPseudoStyles,
			forcedStyles,
			disabledLooks,
			hiddenByDefault: new Set( revealed.keys() ),
			sandbox,
			readable
		} );

		const sharedNodes = shareClasses(
			initialNodes,
			measured.map( ( { base, pseudoRules }, index ) => [
				...base,
				...pseudoRules.flatMap( ( rule ) => rule.declarations ),
				stateDeltas.behaviorKeys[index] ?? ""
			] )
		);
		const merges = mergeLookAlikes(
			sharedNodes,
			measured.map( ( { base, pseudoRules }, index ) => {
				const element = initialNodes[index]?.element;
				return entriesOf(
					base,
					pseudoRules,
					( pseudoElement ) =>
						element ? authoredSidesOf( authored, element, pseudoElement ) : undefined
				);
			} ),
			stateDeltas.behaviorKeys
		);
		const nodes = sharedNodes.map( ( node ) => {
			const merge = merges.get( node.className );
			return merge ? { ...node, className: merge.base, modifier: merge.modifier } : node;
		} );
		const baseRulesFor = ( nodeList: Node[], optimize: boolean ): StyleRule[] => {
			const seen = new Set<string>();
			return nodeList.flatMap( ( node, index ) => {
				const found = measured[index];
				if ( !found || seen.has( node.className ) ) return [];
				seen.add( node.className );
				return [
					{
						state: "default",
						className: node.className,
						pseudoElement: "",
						declarations: optimize ? found.base : found.raw
					},
					...[
						...( optimize ? found.pseudoRules : found.rawPseudoRules ),
						...found.controlPartRules
					]
						.map( ( rule ) => ( { ...rule, className: node.className } ) )
				];
			} );
		};
		const browserFocusRing = authored.isComplete
			&& root.matches( focusableSelector )
			&& !declaresOutline( authored, root );

		restoreDisabled();
		const variants = findVariants( root, { sandbox, tokenizeFor, rootClass } );
		const fontFaces = [ ...new Set( fontFacesFor( root, rules ) ) ];
		const { width, height } = root.getBoundingClientRect();
		const rootShift = ownTransformShiftOf( root );
		const isAllBorderBox = nodes.every( ( { element } ) =>
			[ undefined, ...pseudoElements ].every( ( pseudoElement ) => {
				const style = getComputedStyle( element, pseudoElement );
				return ( pseudoElement && [ "none", "normal" ].includes( style.content ) )
					|| style.boxSizing === "border-box";
			} )
		);

		const browserSets = ( element: Element, property: string ) =>
			!sandbox.inheritsValue(
				element,
				property,
				getComputedStyle( element ).getPropertyValue( property )
			);

		const rootPageClass = rootPageClassOf( root );
		const nameOfPart = ( element: Element ) => baseNameOf( element, rootPageClass );
		const initialClassNames = new Set( initialNodes.map( ( { className } ) => className ) );
		const ghosts = recording
			? ghostPartsOf( recording, {
				rootClass,
				usedClassNames: initialClassNames,
				sandbox,
				baseNameOf: nameOfPart,
				readable
			} )
			: { parts: [], rules: [], placements: [] };
		const capturedElements = new Set( initialNodes.map( ( { element } ) => element ) );
		const followers = recording
			? pointerFollowersOf(
				recording.tracks,
				recording.pointerFrames,
				( element ) => element === root
			)
				.filter( ( { target } ) => capturedElements.has( target ) )
			: [];
		const motion = recording
			? motionStylesOf(
				recording,
				new Set( [
					...capturedElements,
					...ghosts.parts.map( ( { element } ) => element )
				] ),
				rootClass,
				drivenPropertiesOf( followers )
			)
			: null;

		const nodeElements = initialNodes.map( ( { element } ) => element );
		const animationTargets = [
			...animationTargetsOf( nodeElements, defaultStyles, defaultPseudoStyles ),
			...forcedStyles.flatMap( ( { styles } ) =>
				animationTargetsOf(
					nodeElements,
					styles.map( ( { main } ) => main ),
					styles.map( ( { pseudo } ) => pseudo.map( ( { raw } ) => raw ) )
				)
			)
		];
		const keyframes = keyframesByName( animationNames, rules );
		const scriptKeyframes = scriptKeyframesOf( scripted );
		const allKeyframes = new Map( [
			...keyframes,
			...scripted.map( ( { name }, index ) =>
				[ name, scriptKeyframes[index] ?? "" ] as const
			)
		] );
		const keyframeUsers: KeyframeUser[] = [
			...keyframeUsersOf( animationTargets ),
			...scripted.map( ( { element, name } ) => ( {
				element,
				pseudoElement: "",
				names: [ name ]
			} ) )
		];
		const keyframeVariables = keyframeVariablesOf( allKeyframes, keyframeUsers );
		const propertyRules = propertyRulesNamed(
			animatedCustomPropertiesOf(
				allKeyframes.values(),
				animationTargets.map( ( { style } ) => style.get( "transition-property" ) ?? "" )
			),
			rules
		);
		const animationSources: AnimationSource[] = [
			...cssAnimationSourcesOf( root, animationTargets, keyframes ),
			...scriptAnimationSourcesOf( scripted ),
			...( motion && recording ? recordedAnimationSourcesOf( motion, recording ) : [] )
		];

		const outputOf = ( nodeList: Node[], modifierRules: StyleRule[], optimize: boolean ) => {
			const hoistsBorderBox = optimize && isAllBorderBox;
			const elementOfClass = new Map<string, Element>();
			const classOfElement = new Map<Element, string>();
			nodeList.forEach( ( { className, element } ) => {
				if ( !elementOfClass.has( className ) ) elementOfClass.set( className, element );
				classOfElement.set( element, className );
			} );
			const sidesOf = ( className: string, pseudoElement: string ) => {
				const element = elementOfClass.get( className );
				return element ? authoredSidesOf( authored, element, pseudoElement ) : undefined;
			};
			const tidy = ( declarations: string[], sides?: ReadonlySet<string> ) => {
				if ( !optimize ) return declarations;
				const tidied = tidyDeclarations( declarations, sides );
				return hoistsBorderBox ? withoutBorderBox( tidied ) : tidied;
			};
			const built = [
				...[
					...baseRulesFor( nodeList, optimize ),
					...stateDeltas.stateRulesFor( nodeList ),
					...stateDeltas.disabledRulesFor( nodeList )
				]
					.map( ( rule ) => ( {
						...rule,
						declarations: tidy(
							rule.declarations,
							sidesOf( rule.className, rule.pseudoElement )
						)
					} ) ),
				...modifierRules.map( ( rule ) => ( {
					...rule,
					declarations: hoistsBorderBox
						? withoutBorderBox( rule.declarations )
						: rule.declarations
				} ) )
			]
				.filter( ( rule ) => rule.declarations.length > 0 || rule.state === "default" );
			const { rules: fontedRules, resetCss } = optimize
				? inheritControlFonts(
					hoistInherited( built, nodeList, rootClass, browserSets ),
					nodeList,
					root
				)
				: { rules: built, resetCss: "" };
			const { rules: outputRules, converted, styleOf } = optimize
				? withModifierVariables( fontedRules, [ ...merges.values() ] )
				: {
					rules: fontedRules,
					converted: new Set<string>(),
					styleOf: new Map<string, string>()
				};
			const overriddenAttributesOf = attributesOverriddenBy( outputRules );
			const outputVariants = variants.map( ( { parts, ...variant } ) => ( {
				...variant,
				declarations: tidy( variant.declarations ),
				parts: parts.flatMap( ( part ) => {
					const className = classOfElement.get( part.element );
					return className
						? [ { className, declarations: tidy( part.declarations ) } ]
						: [];
				} )
			} ) );
			const ghostNodes = ghosts.parts.map( ( { element, className } ) => ( {
				element,
				className: [ className, motion?.classOf.get( element ) ?? "" ]
					.filter( Boolean )
					.join( " " ),
				style: undefined,
				removedAttributes: []
			} ) );
			const ghostRules = ghosts.rules.map( ( rule ) => ( {
				...rule,
				declarations: tidy( rule.declarations )
			} ) );
			const markup = cleanMarkupOf(
				root,
				nodeList
					.map( ( node ) => {
						const classNames = [
							node.className,
							node.modifier && !converted.has( node.modifier ) ? node.modifier : "",
							motion?.classOf.get( node.element ) ?? ""
						]
							.filter( Boolean );
						return {
							element: node.element,
							className: classNames.join( " " ),
							style: [
								...tokenizer.inlineDeclarationsOf( node.element ),
								...keyframeVariables.elementVariables.get( node.element ) ?? [],
								...node.modifier ? [ styleOf.get( node.modifier ) ?? "" ] : []
							]
								.filter( Boolean )
								.join( "; " ) || undefined,
							removedAttributes: [
								...optimize
									? overriddenAttributesOf( node.element, classNames )
									: [],
								...node.element === root ? rootLift.removedAttributes : []
							]
						};
					} )
					.concat( ghostNodes ),
				{
					addsButtonTypes: optimize,
					isAuthored: ( element, property ) => authored.has( element, property ),
					ghosts: ghosts.placements,
					stills: stillAssets.pathOf,
					external
				}
			);
			const styledClasses = new Set( [
				rootClass,
				...[ ...outputRules, ...ghostRules ]
					.filter( ( rule ) => rule.declarations.length > 0 )
					.map( ( rule ) => rule.className ),
				...motion?.rules.map( ( rule ) => rule.className ) ?? [],
				...outputVariants.flatMap( ( variant ) =>
					variant.parts.map( ( part ) => part.className )
				)
			] );
			withoutUnstyledClasses( markup, styledClasses );
			if ( optimize ) {
				unwrapBareSpans( markup );
				unwrapBarePictures( markup, root );
			}
			return {
				markup,
				hoistsBorderBox,
				resetCss,
				rules: [ ...outputRules, ...ghostRules, ...motion?.rules ?? [] ],
				anatomy: anatomyOf( root, nodeList ),
				variants: outputVariants,
				animations: captureAnimationsOf(
					animationSources,
					( element ) => classOfElement.get( element )
				),
				styledClasses
			};
		};

		const optimized = outputOf(
			nodes,
			[ ...merges.values() ].flatMap( ( merge ) => merge.rules ),
			true
		);
		const raw = outputOf( initialNodes, [], false );
		const rawClassOf = new Map(
			[ ...initialNodes, ...ghosts.parts ]
				.filter( ( { className } ) => raw.styledClasses.has( className ) )
				.map( ( { element, className } ) => [ element, className ] )
		);
		const pointerScript = writePointerScript(
			`.${rootClass}`,
			followers.map( ( follower ) => ( {
				...follower,
				target: partSelectorOf( follower.target, root, rawClassOf )
			} ) )
		);
		const rootCss = [
			...propertyRules.values(),
			...fontFaces,
			...keyframes.values(),
			...scriptKeyframes,
			motion?.keyframesCss ?? ""
		]
			.filter( Boolean )
			.join( "\n\n" );
		const rootVariables = [
			...new Map(
				[
					...keyframeVariables.rootVariables,
					...tokenizer.variables(),
					...attributeVariablesOf( root )
				]
					.map( (
						declaration
					) => [
						declaration.slice( 0, declaration.indexOf( ":" ) ),
						declaration
					] as const )
			)
				.values()
		];
		const themeCss = [
			rootCss,
			rootVariables.length > 0 ? blockCss( ":root", rootVariables ) : ""
		]
			.filter( Boolean )
			.join( "\n\n" );
		const shared = {
			name: guessName( root ),
			kind: properties.kind,
			className: rootClass,
			disabledSelector: canBeDisabled ? ":disabled" : "[aria-disabled=\"true\"]",
			usesDisabledAttribute: canBeDisabled,
			backdrop: backdropOf( root ),
			tokensUsed: tokenizer.usedNames(),
			size: { width: hundredths( width ), height: hundredths( height ) },
			rootShift: {
				x: hundredths( rootShift.x ),
				y: hundredths( rootShift.y )
			},
			frame: frameOf( root, initialNodes[0]?.authoredSizes ?? new Set() ),
			hugsContent: hugsContent( root ),
			browserFocusRing,
			sourceUrl: location.href,
			sourceTitle: document.title,
			handlers: [],
			...( stillAssets.assets.length > 0 ? { assets: stillAssets.assets } : {} ),
			...( recording
				? {
					motion: {
						duration: recording.duration,
						loops: recording.loops,
						sources: motionSources,
						hasKeyframes: ( motion?.rules.length ?? 0 ) > 0,
						hasPointerScript: pointerScript !== ""
					}
				}
				: {} )
		};
		const versionOf = ( output: ReturnType<typeof outputOf>, js: string ): CaptureVersion => {
			const version = {
				html: formatHtml( output.markup ),
				rules: output.rules,
				...statesByStyle( output.rules, { browserFocusRing } ),
				rootCss,
				rootVariables,
				scopedCss: [ output.hoistsBorderBox ? borderBoxScopedCss : "", output.resetCss ]
					.filter( Boolean ),
				anatomy: output.anatomy,
				variants: output.variants,
				animations: output.animations,
				code: {
					css: "",
					html: "",
					react: "",
					tailwind: "",
					tailwindReact: "",
					theme: "",
					js: ""
				}
			};
			const capture = { ...shared, ...version };
			const tailwindMarkup = tailwindMarkupOf( output.markup, capture );
			return {
				...version,
				code: {
					css: cleanCssOf( capture ),
					html: version.html,
					react: reactOf( output.markup, capture.name, properties.kind ),
					tailwind: tailwindMarkup ? formatHtml( tailwindMarkup ) : "",
					tailwindReact: tailwindMarkup
						? reactOf( tailwindMarkup, capture.name, properties.kind )
						: "",
					theme: themeCss,
					js
				}
			};
		};
		return {
			capture: {
				...shared,
				...versionOf( optimized, "" ),
				unoptimized: versionOf( raw, pointerScript )
			},
			parts: {
				root,
				rootClass,
				classOf: rawClassOf,
				usedClassNames: new Set( [
					...initialClassNames,
					...ghosts.parts.map( ( { className } ) => className )
				] ),
				baseNameOf: nameOfPart
			}
		};
	} finally {
		restoreDisabled();
		rootLift.restore();
		tokenizer.destroy();
		sandbox.destroy();
	}
};
