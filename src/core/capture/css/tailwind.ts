import type { ComponentCapture, ComponentState, StyleRule } from "../../../shared/capture/components";
import { splitAtTopLevel } from "../../styles/cssText";
import { cloneMarkup } from "../markup/markup";

type Utility = { prefix: string; namespace: string | null };

const statePrefixes: Record<Exclude<ComponentState, "default">, string> = {
	hover: "hover",
	focus: "focus-visible",
	pressed: "active",
	disabled: "disabled"
};

const singleUtilities: Record<string, Utility> = {
	"background-color": { prefix: "bg", namespace: "color" },
	color: { prefix: "text", namespace: "color" },
	"border-color": { prefix: "border", namespace: "color" },
	"outline-color": { prefix: "outline", namespace: "color" },
	fill: { prefix: "fill", namespace: "color" },
	stroke: { prefix: "stroke", namespace: "color" },
	"font-size": { prefix: "text", namespace: "text" },
	"font-weight": { prefix: "font", namespace: "font-weight" },
	"font-family": { prefix: "font", namespace: "font" },
	"line-height": { prefix: "leading", namespace: "leading" },
	"letter-spacing": { prefix: "tracking", namespace: "tracking" },
	"box-shadow": { prefix: "shadow", namespace: "shadow" },
	width: { prefix: "w", namespace: "spacing" },
	height: { prefix: "h", namespace: "spacing" },
	"min-width": { prefix: "min-w", namespace: "spacing" },
	"min-height": { prefix: "min-h", namespace: "spacing" },
	"max-width": { prefix: "max-w", namespace: "container" },
	opacity: { prefix: "opacity", namespace: null },
	"z-index": { prefix: "z", namespace: null },
	"outline-offset": { prefix: "outline-offset", namespace: null },
	"outline-width": { prefix: "outline", namespace: null }
};

const sidedUtilities: Record<string, { prefixes: string[]; namespace: string }> = {
	padding: { prefixes: [ "p", "py", "px", "pt", "pr", "pb", "pl" ], namespace: "spacing" },
	margin: { prefixes: [ "m", "my", "mx", "mt", "mr", "mb", "ml" ], namespace: "spacing" },
	"border-radius": {
		prefixes: [ "rounded", "", "", "rounded-tl", "rounded-tr", "rounded-br", "rounded-bl" ],
		namespace: "radius"
	},
	gap: { prefixes: [ "gap", "gap-y", "gap-x" ], namespace: "spacing" }
};

const keywordUtilities: Record<string, Record<string, string>> = {
	display: {
		flex: "flex",
		"inline-flex": "inline-flex",
		block: "block",
		"inline-block": "inline-block",
		grid: "grid",
		"inline-grid": "inline-grid",
		inline: "inline",
		none: "hidden"
	},
	"align-items": {
		center: "items-center",
		"flex-start": "items-start",
		"flex-end": "items-end",
		baseline: "items-baseline",
		stretch: "items-stretch"
	},
	"justify-content": {
		center: "justify-center",
		"flex-start": "justify-start",
		"flex-end": "justify-end",
		"space-between": "justify-between",
		"space-around": "justify-around",
		"space-evenly": "justify-evenly"
	},
	"flex-direction": { row: "flex-row", column: "flex-col" },
	"flex-wrap": { wrap: "flex-wrap", nowrap: "flex-nowrap" },
	"text-align": { left: "text-left", center: "text-center", right: "text-right" },
	"font-style": { italic: "italic", normal: "not-italic" },
	"text-transform": { uppercase: "uppercase", lowercase: "lowercase", capitalize: "capitalize" },
	"white-space": { nowrap: "whitespace-nowrap", pre: "whitespace-pre" },
	"text-decoration-line": {
		underline: "underline",
		none: "no-underline",
		"line-through": "line-through"
	},
	"border-style": {
		solid: "border-solid",
		dashed: "border-dashed",
		dotted: "border-dotted",
		none: "border-none"
	},
	"outline-style": { solid: "outline-solid", none: "outline-none", dashed: "outline-dashed" },
	position: { relative: "relative" },
	overflow: { hidden: "overflow-hidden", auto: "overflow-auto" },
	"user-select": { none: "select-none" }
};

const spacingStep = /^calc\(var\(--spacing\) \* ([\d.]+)\)$/;
const variableValue = /^var\((--[\w-]+)\)$/;

const arbitrary = ( value: string ) => value.trim().replace( /\s+/g, "_" );

const keyFromValue = ( value: string, namespace: string | null ) => {
	const step = spacingStep.exec( value )?.[1];
	if ( step && namespace === "spacing" ) return step;
	const name = variableValue.exec( value )?.[1];
	if ( name && namespace && name.startsWith( `--${namespace}-` ) ) {
		return name.slice( namespace.length + 3 );
	}
	return null;
};

const utilityFor = ( prefix: string, value: string, namespace: string | null ) => {
	const key = keyFromValue( value, namespace );
	if ( key === "DEFAULT" ) return prefix;
	if ( key ) return `${prefix}-${key}`;
	if ( prefix === "border" && value === "1px" ) return "border";
	return `${prefix}-[${arbitrary( value )}]`;
};

const partsOf = ( value: string ) =>
	splitAtTopLevel( value, ( character ) => character === " " ).parts.filter( Boolean );

const sidedClasses = ( prefixes: string[], parts: string[], namespace: string ) => {
	const [
		all = "",
		vertical = "",
		horizontal = "",
		top = "",
		right = "",
		bottom = "",
		left = ""
	] = prefixes;
	const [ first = "", second = first, third = first, fourth = second ] = parts;
	if ( parts.length === 1 ) return [ utilityFor( all, first, namespace ) ];
	if ( parts.length === 2 && vertical && horizontal ) {
		return [
			utilityFor( vertical, first, namespace ),
			utilityFor( horizontal, second, namespace )
		];
	}
	return [
		utilityFor( top, first, namespace ),
		utilityFor( right, second, namespace ),
		utilityFor( bottom, third, namespace ),
		utilityFor( left, fourth, namespace )
	];
};

const borderClasses = ( value: string ) =>
	partsOf( value ).map( ( part ) => {
		if ( /^-?[\d.]+(px|rem|em)$/.test( part ) ) return utilityFor( "border", part, null );
		const keyword = keywordUtilities["border-style"]?.[part];
		return keyword ?? utilityFor( "border", part, "color" );
	} );

const classesOfDeclaration = ( declaration: string ) => {
	const colon = declaration.indexOf( ":" );
	const property = declaration.slice( 0, colon ).trim();
	const value = declaration.slice( colon + 1 ).replace( /;$/, "" ).trim();
	const keyword = keywordUtilities[property]?.[value];
	if ( keyword ) return [ keyword ];
	const single = singleUtilities[property];
	if ( single ) return [ utilityFor( single.prefix, value, single.namespace ) ];
	const sided = sidedUtilities[property];
	if ( sided ) return sidedClasses( sided.prefixes, partsOf( value ), sided.namespace );
	if ( property === "border" ) return borderClasses( value );
	if ( property === "border-width" ) {
		return sidedClasses(
			[ "border", "border-y", "border-x", "border-t", "border-r", "border-b", "border-l" ],
			partsOf( value ),
			""
		);
	}
	return [ `[${property}:${arbitrary( value )}]` ];
};

const variantPrefixOf = ( rule: StyleRule, rootClass: string ) => {
	const self = rule.selfState ? `${rule.selfState.replace( /^:/, "" )}:` : "";
	const pseudo = `${self}${
		rule.pseudoElement ? `${rule.pseudoElement.replace( /^::/, "" )}:` : ""
	}`;
	if ( rule.state === "default" ) return pseudo;
	const state = statePrefixes[rule.state];
	return rule.className === rootClass ? `${state}:${pseudo}` : `group-${state}:${pseudo}`;
};

const propertyOf = ( declaration: string ) =>
	declaration.slice( 0, declaration.indexOf( ":" ) ).trim();

const mergedRulesOf = ( capture: ComponentCapture, classNames: string[] ) => {
	const merged = new Map<string, StyleRule>();
	for ( const name of classNames ) {
		for (
			const rule of capture.rules.filter( ( candidate ) => candidate.className === name )
		) {
			const key = `${rule.state}|${rule.selfState ?? ""}|${rule.pseudoElement}`;
			const declarations = new Map(
				( merged.get( key )?.declarations ?? [] ).map( ( declaration ) =>
					[ propertyOf( declaration ), declaration ] as const
				)
			);
			for ( const declaration of rule.declarations ) {
				declarations.set( propertyOf( declaration ), declaration );
			}
			merged.set( key, {
				...rule,
				className: classNames[0] ?? name,
				declarations: [ ...declarations.values() ]
			} );
		}
	}
	return [ ...merged.values() ];
};

export const tailwindClassesOf = ( capture: ComponentCapture, classAttribute: string ) => {
	const classNames = classAttribute.split( /\s+/ ).filter( Boolean );
	const className = classNames[0] ?? "";
	const rules = mergedRulesOf( capture, classNames );
	const needsGroup = className === capture.className
		&& capture.rules.some( ( rule ) =>
			rule.state !== "default" && rule.className !== className
		);
	return [
		...( needsGroup ? [ "group" ] : [] ),
		...rules.flatMap( ( rule ) =>
			rule
				.declarations
				.filter( ( declaration ) =>
					!declaration.startsWith( "content:" ) || rule.pseudoElement
				)
				.flatMap( classesOfDeclaration )
				.map( ( utility ) => `${variantPrefixOf( rule, capture.className )}${utility}` )
		)
	];
};

export const tailwindMarkupOf = ( markup: Element, capture: ComponentCapture ) => {
	const clone = cloneMarkup( markup );
	if ( !clone ) return null;
	for ( const element of [ clone, ...clone.querySelectorAll( "[class]" ) ] ) {
		const className = element.getAttribute( "class" );
		if ( className ) {
			element.setAttribute( "class", tailwindClassesOf( capture, className ).join( " " ) );
		}
	}
	return clone;
};
