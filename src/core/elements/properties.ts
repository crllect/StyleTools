import type { AppearanceProperties, Border, BorderSide, BoxProperties, BoxShadow, Corners, CssColor, CssSides, Declaration, DescribedElement, LayoutProperties, PositionProperties, Sides, TextProperties } from "../../shared/properties";
import { shorthandOf } from "../../shared/properties";
import { componentKindOf, ownText } from "../capture/componentKind";
import { parseCssColor, toHex } from "../color/cssColor";
import { parentAcrossShadows } from "../frames/shadowRoots";
import { readableClassesOf } from "../selectors/classNames";
import { deepSelectorFor, shortNameOf } from "../selectors/selector";
import { splitAtTopLevel } from "../styles/cssText";
import { animationCountOf, distancesOf, seenTextColorOf, shadowNoteOf, textBackgroundOf } from "./elementExtras";
import { untransformedBoxOf } from "./transforms";
import { fontSizeOf, rootFontSize, roundTo } from "./units";

type ReadComputed = ( property: string ) => string;

const maxNameLength = 32;
const transparent = "rgba(0, 0, 0, 0)";
const sideNames = [ "top", "right", "bottom", "left" ] as const;
const transformProperties = [ "translate", "rotate", "scale", "transform" ];
const flexItemProperties = [ "flex", "align-self", "order" ];
const gridItemProperties = [ "grid-column", "grid-row", "justify-self", "align-self", "order" ];
const initialItemValues: Record<string, string[]> = {
	flex: [ "0 1 auto" ],
	"align-self": [ "auto" ],
	"justify-self": [ "auto" ],
	"grid-column": [ "auto", "auto / auto" ],
	"grid-row": [ "auto", "auto / auto" ],
	order: [ "0" ]
};
const lengthPattern = /-?\d*\.?\d+px/g;
const colorAtEdge =
	/^([a-z-]+\([^)]*\)|#[\da-f]+|[a-z]+)\s+|\s+([a-z-]+\([^)]*\)|#[\da-f]+|[a-z]+)$/i;
const devKinds: Record<string, ( tag: string ) => string> = {
	Frame: ( tag ) => tag,
	Rectangle: ( tag ) => tag,
	Vector: () => "svg",
	Embed: () => "iframe"
};

const pixels = ( value: string ) => parseFloat( value ) || 0;

const sidesOf = ( style: CSSStyleDeclaration, prefix: string, suffix = "" ): Sides => ( {
	top: pixels( style.getPropertyValue( `${prefix}-top${suffix}` ) ),
	right: pixels( style.getPropertyValue( `${prefix}-right${suffix}` ) ),
	bottom: pixels( style.getPropertyValue( `${prefix}-bottom${suffix}` ) ),
	left: pixels( style.getPropertyValue( `${prefix}-left${suffix}` ) )
} );

const cssSidesOf = ( read: ReadComputed, prefix: string ): CssSides => ( {
	top: read( `${prefix}-top` ),
	right: read( `${prefix}-right` ),
	bottom: read( `${prefix}-bottom` ),
	left: read( `${prefix}-left` )
} );

const colorOf = ( cssColor: string ): CssColor => {
	const parsed = parseCssColor( cssColor );
	return {
		hex: parsed ? toHex( parsed.rgb ) : cssColor,
		opacity: roundTo( ( parsed?.alpha ?? 1 ) * 100, 0 ),
		css: cssColor
	};
};

const computedReaderOf = ( element: Element, style: CSSStyleDeclaration ): ReadComputed => {
	const map = ( () => {
		try {
			return element.computedStyleMap();
		} catch {
			return null;
		}
	} )();
	return ( property ) => {
		try {
			return map?.get( property )?.toString() ?? style.getPropertyValue( property );
		} catch {
			return style.getPropertyValue( property );
		}
	};
};

const devKindOf = ( element: Element, style: CSSStyleDeclaration ) => {
	const kind = componentKindOf( element, style );
	return devKinds[kind]?.( element.localName ) ?? kind;
};

const obfuscatedCharacters = /[㐀-鿿-豈-﫿]/g;
const cjkLanguages = /^(zh|ja|ko)\b/i;

export const isObfuscatedText = ( element: Element, text: string ) => {
	const letters = text.replace( /\s/g, "" );
	if ( !letters ) return false;
	const language = element.closest( "[lang]" )?.getAttribute( "lang" ) ?? "";
	if ( cjkLanguages.test( language ) ) return false;
	return ( letters.match( obfuscatedCharacters )?.length ?? 0 ) / letters.length > 0.5;
};

const labelOf = ( element: Element ) => {
	const label = element.getAttribute( "aria-label" )
		?? element.getAttribute( "alt" )
		?? element.getAttribute( "title" );
	const raw = ( label ?? element.textContent ?? "" ).replace( /\s+/g, " " ).trim();
	const text = isObfuscatedText( element, raw ) ? "" : raw;
	const fallback = element.id || readableClassesOf( element )[0] || element.localName;
	const chosen = text || fallback;
	return chosen.length > maxNameLength ? `${chosen.slice( 0, maxNameLength - 1 )}` : chosen;
};

export const friendlyNameOf = ( element: Element ) => {
	const kind = devKindOf( element, getComputedStyle( element ) );
	return kind === "Page" ? kind : `${kind} - ${labelOf( element )}`;
};

const boxOf = (
	style: CSSStyleDeclaration,
	read: ReadComputed,
	rect: { width: number; height: number }
): BoxProperties => ( {
	width: roundTo( rect.width, 2 ),
	height: roundTo( rect.height, 2 ),
	cssWidth: read( "width" ),
	cssHeight: read( "height" ),
	minWidth: read( "min-width" ),
	maxWidth: read( "max-width" ),
	minHeight: read( "min-height" ),
	maxHeight: read( "max-height" ),
	margin: sidesOf( style, "margin" ),
	cssMargin: cssSidesOf( read, "margin" ),
	padding: sidesOf( style, "padding" ),
	cssPadding: cssSidesOf( read, "padding" ),
	boxSizing: style.boxSizing
} );

const transformsOf = ( read: ReadComputed ): Declaration[] =>
	transformProperties
		.map( ( property ) => ( { property, value: read( property ) } ) )
		.filter( ( { value } ) => value !== "" && value !== "none" );

const positionOf = (
	style: CSSStyleDeclaration,
	read: ReadComputed,
	offset: { x: number; y: number }
): PositionProperties => {
	const isStatic = style.position === "static";
	return {
		position: style.position,
		inset: isStatic ? null : {
			top: read( "top" ),
			right: read( "right" ),
			bottom: read( "bottom" ),
			left: read( "left" )
		},
		usedInset: isStatic ? null : {
			top: pixels( style.top ),
			right: pixels( style.right ),
			bottom: pixels( style.bottom ),
			left: pixels( style.left )
		},
		offset,
		transform: transformsOf( read )
	};
};

const isFlexDisplay = ( display: string ) => display.includes( "flex" );

const isGridDisplay = ( display: string ) => display.includes( "grid" );

const itemOf = ( style: CSSStyleDeclaration, parentStyle: CSSStyleDeclaration | null ) => {
	const parentDisplay = parentStyle?.display ?? "";
	const properties = isGridDisplay( parentDisplay )
		? gridItemProperties
		: isFlexDisplay( parentDisplay )
		? flexItemProperties
		: [];
	return properties
		.map( ( property ) => ( { property, value: style.getPropertyValue( property ) } ) )
		.filter( ( { property, value } ) =>
			value !== "" && !( initialItemValues[property] ?? [] ).includes( value )
		);
};

const layoutOf = (
	style: CSSStyleDeclaration,
	read: ReadComputed,
	parentStyle: CSSStyleDeclaration | null
): LayoutProperties => {
	const isFlex = isFlexDisplay( style.display );
	const isGrid = isGridDisplay( style.display );
	const hasGap = ( isFlex || isGrid )
		&& ( style.rowGap !== "normal" || style.columnGap !== "normal" );
	return {
		display: style.display,
		flex: isFlex
			? {
				direction: style.flexDirection,
				wrap: style.flexWrap,
				justifyContent: style.justifyContent,
				alignItems: style.alignItems
			}
			: null,
		grid: isGrid
			? {
				columns: read( "grid-template-columns" ),
				rows: read( "grid-template-rows" ),
				justifyItems: style.justifyItems,
				alignItems: style.alignItems
			}
			: null,
		gap: hasGap ? { row: style.rowGap, column: style.columnGap } : null,
		item: itemOf( style, parentStyle )
	};
};

const cornersOf = ( style: CSSStyleDeclaration ): Corners => ( {
	topLeft: pixels( style.borderTopLeftRadius ),
	topRight: pixels( style.borderTopRightRadius ),
	bottomRight: pixels( style.borderBottomRightRadius ),
	bottomLeft: pixels( style.borderBottomLeftRadius )
} );

const borderSideOf = ( style: CSSStyleDeclaration, side: typeof sideNames[number] ): BorderSide => {
	const lineStyle = style.getPropertyValue( `border-${side}-style` );
	const isDrawn = lineStyle !== "none" && lineStyle !== "hidden";
	return {
		width: isDrawn ? pixels( style.getPropertyValue( `border-${side}-width` ) ) : 0,
		style: lineStyle,
		...colorOf( style.getPropertyValue( `border-${side}-color` ) )
	};
};

const borderOf = ( style: CSSStyleDeclaration ): Border | null => {
	const [ top, right, bottom, left ] = sideNames.map( ( side ) => borderSideOf( style, side ) );
	if ( !top || !right || !bottom || !left ) return null;
	return [ top, right, bottom, left ].some( ( side ) => side.width > 0 )
		? { top, right, bottom, left }
		: null;
};

const shadowOf = ( shadow: string ): BoxShadow => {
	const inset = /\binset\b/.test( shadow );
	const withoutInset = shadow.replace( /\binset\b/, "" ).trim();
	const colorMatch = colorAtEdge.exec( withoutInset );
	const color = colorMatch?.[1] ?? colorMatch?.[2] ?? "rgb(0, 0, 0)";
	const [ x = 0, y = 0, blur = 0, spread = 0 ] = ( withoutInset.match( lengthPattern ) ?? [] )
		.map( pixels );
	const { hex, opacity } = colorOf( color );
	return { x, y, blur, spread, hex, opacity, inset };
};

const isVisibleShadow = ( { x, y, blur, spread, opacity }: BoxShadow ) =>
	opacity > 0 && [ x, y, blur, spread ].some( ( length ) => length !== 0 );

const visibleShadowsOf = ( boxShadow: string ) =>
	boxShadow === "none" ? [] : splitAtTopLevel( boxShadow, ( character ) => character === "," )
		.parts
		.map( ( part ) => part.trim() )
		.filter( ( part ) => isVisibleShadow( shadowOf( part ) ) );

const backgroundImagesOf = ( style: CSSStyleDeclaration ) =>
	splitAtTopLevel( style.backgroundImage, ( character ) => character === "," )
		.parts
		.map( ( layer ) => layer.trim() )
		.filter( ( layer ) => layer !== "" && layer !== "none" );

const appearanceOf = ( style: CSSStyleDeclaration ): AppearanceProperties => ( {
	opacity: roundTo( Number.parseFloat( style.opacity ) || 0, 2 ),
	mixBlendMode: style.mixBlendMode,
	overflow: style.overflow,
	radius: cornersOf( style ),
	background: {
		color: style.backgroundColor === transparent ? null : colorOf( style.backgroundColor ),
		images: backgroundImagesOf( style )
	},
	border: borderOf( style ),
	boxShadow: visibleShadowsOf( style.boxShadow ).map( shadowOf ),
	filter: style.filter,
	backdropFilter: style.backdropFilter
} );

const lengthOrNormal = ( value: string ) =>
	value === "normal" ? "normal" : roundTo( pixels( value ), 2 );

const textOf = ( element: Element, style: CSSStyleDeclaration ): TextProperties | null => {
	const preview = ownText( element )
		|| ( element.children.length === 0 ? ( element.textContent ?? "" ).trim() : "" );
	if ( !preview ) return null;
	const { hex, opacity } = colorOf( style.color );
	return {
		fontFamily: ( style.fontFamily.split( "," )[0] ?? "" ).replace( /["']/g, "" ).trim(),
		fontWeight: Number( style.fontWeight ) || 400,
		fontSize: pixels( style.fontSize ),
		parentFontSize: element.parentElement
			? fontSizeOf( element.parentElement )
			: rootFontSize(),
		lineHeight: lengthOrNormal( style.lineHeight ),
		letterSpacing: lengthOrNormal( style.letterSpacing ),
		align: style.textAlign,
		decoration: style.textDecorationLine,
		transform: style.textTransform,
		hex,
		opacity,
		backgroundHex: textBackgroundOf( element ),
		seenHex: seenTextColorOf( element )?.hex ?? null,
		preview: preview.length > maxNameLength * 2
			? `${preview.slice( 0, maxNameLength * 2 - 1 )}`
			: preview
	};
};

const px = ( value: number ) => `${roundTo( value, 2 )}px`;

const sidesCss = ( { top, right, bottom, left }: Sides ) =>
	shorthandOf( [ top, right, bottom, left ].map( px ) );

const hasAnySide = ( sides: Sides ) => Object.values( sides ).some( ( side ) => side !== 0 );

const isSetSize = ( value: string ) => ![ "auto", "none", "0px", "" ].includes( value );

const when = ( condition: boolean, ...declarations: string[] ) => condition ? declarations : [];

const layoutCss = ( { display, flex, grid, gap, item }: LayoutProperties ) => [
	...when( display !== "block" && display !== "inline", `display: ${display};` ),
	...( flex
		? [
			...when( flex.direction !== "row", `flex-direction: ${flex.direction};` ),
			...when( flex.wrap !== "nowrap", `flex-wrap: ${flex.wrap};` ),
			...when( flex.justifyContent !== "normal", `justify-content: ${flex.justifyContent};` ),
			...when( flex.alignItems !== "normal", `align-items: ${flex.alignItems};` )
		]
		: [] ),
	...( grid
		? [
			...when( grid.columns !== "none", `grid-template-columns: ${grid.columns};` ),
			...when( grid.rows !== "none", `grid-template-rows: ${grid.rows};` ),
			...when(
				![ "normal", "legacy" ].includes( grid.justifyItems ),
				`justify-items: ${grid.justifyItems};`
			),
			...when( grid.alignItems !== "normal", `align-items: ${grid.alignItems};` )
		]
		: [] ),
	...( gap ? [ `gap: ${shorthandOf( [ gap.row, gap.column ] )};` ] : [] ),
	...item.map( ( { property, value } ) => `${property}: ${value};` )
];

const positionCss = ( { position, inset, transform }: PositionProperties ) => [
	...when( position !== "static", `position: ${position};` ),
	...sideNames.flatMap( ( side ) =>
		inset && inset[side] !== "auto" ? [ `${side}: ${inset[side]};` ] : []
	),
	...transform.map( ( { property, value } ) => `${property}: ${value};` )
];

const marginCss = ( margin: CssSides ) => shorthandOf( sideNames.map( ( side ) => margin[side] ) );

const hasMargin = ( margin: CssSides ) => sideNames.some( ( side ) => margin[side] !== "0px" );

const boxCss = ( box: BoxProperties ) => [
	...when( isSetSize( box.cssWidth ), `width: ${box.cssWidth};` ),
	...when( isSetSize( box.cssHeight ), `height: ${box.cssHeight};` ),
	...when( isSetSize( box.minWidth ), `min-width: ${box.minWidth};` ),
	...when( isSetSize( box.maxWidth ), `max-width: ${box.maxWidth};` ),
	...when( isSetSize( box.minHeight ), `min-height: ${box.minHeight};` ),
	...when( isSetSize( box.maxHeight ), `max-height: ${box.maxHeight};` ),
	...when( hasMargin( box.cssMargin ), `margin: ${marginCss( box.cssMargin )};` ),
	...when( hasAnySide( box.padding ), `padding: ${sidesCss( box.padding )};` )
];

const borderSideCss = ( { width, style, hex, opacity, css }: BorderSide ) =>
	`${px( width )} ${style} ${opacity < 100 ? css : hex}`;

const borderCss = ( border: Border | null ) => {
	if ( !border ) return [];
	const sides = sideNames.map( ( side ) => borderSideCss( border[side] ) );
	return sides.every( ( side ) => side === sides[0] )
		? [ `border: ${sides[0]};` ]
		: sideNames.flatMap( ( side, index ) =>
			border[side].width > 0 ? [ `border-${side}: ${sides[index]};` ] : []
		);
};

const appearanceCss = ( appearance: AppearanceProperties, style: CSSStyleDeclaration ) => {
	const { background, radius, opacity, mixBlendMode, overflow, filter, backdropFilter } =
		appearance;
	const shadows = visibleShadowsOf( style.boxShadow );
	return [
		...( background.color
			? [
				`background-color: ${
					background.color.opacity < 100 ? background.color.css : background.color.hex
				};`
			]
			: [] ),
		...when(
			background.images.length > 0,
			`background-image: ${background.images.join( ", " )};`
		),
		...borderCss( appearance.border ),
		...when( Object.values( radius ).some( Boolean ), `border-radius: ${style.borderRadius};` ),
		...when( shadows.length > 0, `box-shadow: ${shadows.join( ", " )};` ),
		...when( opacity < 1, `opacity: ${opacity};` ),
		...when( mixBlendMode !== "normal", `mix-blend-mode: ${mixBlendMode};` ),
		...when( overflow !== "visible", `overflow: ${overflow};` ),
		...when( filter !== "none", `filter: ${filter};` ),
		...when( backdropFilter !== "none", `backdrop-filter: ${backdropFilter};` )
	];
};

const textCss = ( text: TextProperties | null, style: CSSStyleDeclaration ) =>
	text
		? [
			`font-family: ${style.fontFamily};`,
			`font-size: ${px( text.fontSize )};`,
			`font-weight: ${text.fontWeight};`,
			`line-height: ${style.lineHeight};`,
			...when( text.letterSpacing !== "normal", `letter-spacing: ${style.letterSpacing};` ),
			...when( text.transform !== "none", `text-transform: ${text.transform};` ),
			...when( text.decoration !== "none", `text-decoration: ${text.decoration};` ),
			`color: ${text.opacity < 100 ? style.color : text.hex};`
		]
		: [];

const cssOf = (
	properties: Omit<DescribedElement, "css">,
	style: CSSStyleDeclaration
) => [
	...layoutCss( properties.layout ),
	...positionCss( properties.position ),
	...boxCss( properties.box ),
	...appearanceCss( properties.appearance, style ),
	...textCss( properties.text, style )
]
	.join( "\n" );

export const describeElement = (
	element: Element,
	framePath: string[] = []
): DescribedElement => {
	const style = getComputedStyle( element );
	const read = computedReaderOf( element, style );
	const parent = parentAcrossShadows( element );
	const parentStyle = parent ? getComputedStyle( parent ) : null;
	const rect = untransformedBoxOf( element )?.border ?? element.getBoundingClientRect();
	const parentRect = parent?.getBoundingClientRect();
	const kind = componentKindOf( element, style );
	const properties: Omit<DescribedElement, "css"> = {
		tag: element.localName,
		kind,
		name: kind === "Page" ? document.title || location.hostname : labelOf( element ),
		shortName: shortNameOf( element ),
		selector: deepSelectorFor( element ),
		framePath,
		box: boxOf( style, read, rect ),
		position: positionOf( style, read, {
			x: roundTo( rect.left - ( parentRect?.left ?? 0 ), 2 ),
			y: roundTo( rect.top - ( parentRect?.top ?? 0 ), 2 )
		} ),
		layout: layoutOf( style, read, parentStyle ),
		appearance: appearanceOf( style ),
		text: textOf( element, style ),
		fontBases: { root: rootFontSize(), element: fontSizeOf( element ) },
		distances: distancesOf( element ),
		animationCount: animationCountOf( element ),
		shadowNote: shadowNoteOf( element )
	};
	return { ...properties, css: cssOf( properties, style ) };
};
