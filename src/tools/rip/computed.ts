import { animationsWithin } from "../../core/frames/shadowRoots";
import { declarationsOf } from "../../core/styles/cssText";
import type { Sandbox } from "./sandbox";

const logicalProperty = /(^|-)(block|inline)(-|$)|-(start|end)-(start|end)-radius$/;
const skippedPrefixes = [ "-webkit-" ];
const keptPrefixed = new Set( [
	"-webkit-font-smoothing",
	"-webkit-text-fill-color",
	"-webkit-text-stroke-width",
	"-webkit-text-stroke-color",
	"-webkit-line-clamp",
	"-webkit-box-orient",
	"-webkit-box-reflect",
	"-webkit-text-security",
	"-webkit-mask-box-image-source",
	"-webkit-mask-box-image-slice",
	"-webkit-mask-box-image-width",
	"-webkit-mask-box-image-outset",
	"-webkit-mask-box-image-repeat"
] );
const followingTextColor = new Set( [
	"border-top-color",
	"border-right-color",
	"border-bottom-color",
	"border-left-color",
	"outline-color",
	"text-decoration-color",
	"text-emphasis-color",
	"column-rule-color",
	"row-rule-color",
	"caret-color",
	"-webkit-text-fill-color",
	"-webkit-text-stroke-color"
] );
const inheritedColorFollowers = new Set( [
	"-webkit-text-fill-color",
	"-webkit-text-stroke-color",
	"caret-color"
] );
const identityTransforms = [
	"matrix(1, 0, 0, 1, 0, 0)",
	"matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)"
];
const originDependsOn: Record<string, string> = {
	"transform-origin": "transform",
	"perspective-origin": "perspective"
};
const sides = [ "top", "right", "bottom", "left" ];
const shorthandGroups = [
	sides.map( ( side ) => `margin-${side}` ),
	sides.map( ( side ) => `padding-${side}` ),
	sides.map( ( side ) => `border-${side}-width` ),
	sides.map( ( side ) => `border-${side}-style` ),
	[ "top-left", "top-right", "bottom-right", "bottom-left" ].map( ( corner ) =>
		`border-${corner}-radius`
	),
	sides
];

export const isNoise = ( property: string, style: CSSStyleDeclaration ) => {
	if ( logicalProperty.test( property ) ) return true;
	if (
		!keptPrefixed.has( property )
		&& skippedPrefixes.some( ( prefix ) => property.startsWith( prefix ) )
	) {
		return true;
	}
	if ( property === "transform" && identityTransforms.includes( style.transform ) ) return true;
	const dependency = originDependsOn[property];
	return dependency !== undefined
		&& [ "none", ...identityTransforms ].includes( style.getPropertyValue( dependency ) );
};

const completeShorthandGroups = ( kept: Map<string, string>, style: CSSStyleDeclaration ) => {
	for ( const group of shorthandGroups ) {
		if ( group.filter( ( property ) => kept.has( property ) ).length < 2 ) continue;
		for ( const property of group ) kept.set( property, style.getPropertyValue( property ) );
	}
};

const alwaysDropped = [ "text-size-adjust", "-webkit-text-size-adjust" ];
const tabPreservingCollapse = [ "preserve", "preserve-spaces", "break-spaces" ];

const preservesTabs = ( element: Element ) =>
	tabPreservingCollapse.includes( getComputedStyle( element ).whiteSpaceCollapse );

const rendersTabs = ( element: Element ) => {
	const walker = document.createTreeWalker( element, NodeFilter.SHOW_TEXT );
	for ( let text = walker.nextNode(); text; text = walker.nextNode() ) {
		const parent = text.parentElement;
		if ( parent && ( text.textContent ?? "" ).includes( "\t" ) && preservesTabs( parent ) ) {
			return true;
		}
	}
	return false;
};

const listStyleProperties = [ "list-style-type", "list-style-position", "list-style-image" ];

const passesListStyle = ( element: Element ) =>
	[ ...element.children ].some( ( child ) => getComputedStyle( child ).display === "list-item" );

const dropInvisible = (
	kept: Map<string, string>,
	style: CSSStyleDeclaration,
	defaults: Map<string, string>,
	element?: Element
) => {
	for ( const side of sides ) {
		if ( parseFloat( style.getPropertyValue( `border-${side}-width` ) ) !== 0 ) continue;
		kept.delete( `border-${side}-width` );
		kept.delete( `border-${side}-color` );
		if ( ( defaults.get( `border-${side}-style` ) ?? "none" ) === "none" ) {
			kept.delete( `border-${side}-style` );
		} else {
			kept.set( `border-${side}-style`, "none" );
		}
	}
	if ( style.outlineStyle === "none" || parseFloat( style.outlineWidth ) === 0 ) {
		[ "outline-color", "outline-style", "outline-width", "outline-offset" ].forEach( (
			property
		) => kept.delete( property ) );
	}
	const keepsListStyle = style.display === "list-item"
		|| !listStyleProperties.some( ( property ) => kept.has( property ) )
		|| ( element !== undefined && passesListStyle( element ) );
	if ( !keepsListStyle ) listStyleProperties.forEach( ( property ) => kept.delete( property ) );
	for ( const property of [ "min-width", "min-height" ] ) {
		if ( kept.get( property ) === "auto" ) kept.delete( property );
	}
	alwaysDropped.forEach( ( property ) => kept.delete( property ) );
	if ( kept.has( "tab-size" ) && !( element && rendersTabs( element ) ) ) {
		kept.delete( "tab-size" );
	}
};

const monospaceSized = "monospace";

const isDefault = (
	property: string,
	value: string,
	style: CSSStyleDeclaration,
	defaults: Map<string, string>
) => value === defaults.get( property )
	&& ( property !== "font-size"
		|| defaults.get( "font-family" ) !== monospaceSized
		|| style.fontFamily === monospaceSized );

export const meaningfulDeclarations = (
	style: CSSStyleDeclaration,
	defaults: Map<string, string>,
	inheritedFrom: CSSStyleDeclaration | null,
	sandbox: Sandbox,
	element?: Element
) => {
	const kept = new Map<string, string>();
	for ( const property of style ) {
		if ( isNoise( property, style ) ) continue;
		const value = style.getPropertyValue( property );
		const parentValue = inheritedFrom?.getPropertyValue( property );
		const matchesParent = parentValue === value;
		const inheritsFromParent = ( candidate: string ) =>
			element
				? sandbox.inheritsValue( element, property, candidate )
				: sandbox.isInherited( property, candidate );
		const overridesParent = () =>
			parentValue !== undefined
			&& !matchesParent
			&& sandbox.isInherited( property, parentValue )
			&& inheritsFromParent( parentValue );
		if ( followingTextColor.has( property ) && value === style.color ) {
			const parentHasOwnValue = parentValue !== inheritedFrom?.color;
			if (
				inheritedColorFollowers.has( property ) && parentHasOwnValue && overridesParent()
			) {
				kept.set( property, "currentcolor" );
			}
			continue;
		}
		if ( isDefault( property, value, style, defaults ) && !overridesParent() ) continue;
		const parentFollowsColor = followingTextColor.has( property )
			&& parentValue === inheritedFrom?.color;
		if ( matchesParent && !parentFollowsColor && inheritsFromParent( value ) ) continue;
		kept.set( property, value );
	}
	dropInvisible( kept, style, defaults, element );
	completeShorthandGroups( kept, style );
	dropInvisible( kept, style, defaults, element );
	return declarationsOf( sandbox.compress( kept ), document.baseURI );
};

export const settleTransitionsWithin = ( root: Element ) => {
	for ( const animation of animationsWithin( root ) ) {
		if ( animation instanceof CSSTransition ) animation.finish();
	}
};
