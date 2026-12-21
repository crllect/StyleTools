import { exportValueOf } from "../../../shared/tokens/tokenExport";
import type { Token } from "../../../shared/tokens/tokens";
import { createElement } from "../../../ui/dom";
import { createRuleIndex } from "../../selectors/ruleIndex";
import { loosenSelector, matchesLoosened } from "../../selectors/selectorParsing";
import { splitAtTopLevel } from "../../styles/cssText";
import type { WalkedRule } from "../../styles/styleSheets";
import { styleOf } from "../../styles/styleSheets";
import { replaceVariables, variableNamesIn } from "../../styles/variableCalls";
import { flatParentOf, isFlatWithin } from "../markup/flatTree";
import type { RulesFor } from "./scopedRules";

const colorFunction = /(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\([^()]*\)|#[\da-f]{3,8}\b/gi;
const spacingProperties = /^(padding|margin|gap|row-gap|column-gap)(-|$)/;
const variableReference = /var\(\s*(--[\w-]+)/g;
const inheritedProperty =
	/^(color|font|line-height|letter-spacing|word-spacing|text-|white-space|direction|cursor|list-style|visibility)/;
const trivialValues = new Set( [
	"0px",
	"0",
	"none",
	"normal",
	"auto",
	"transparent",
	"rgba(0, 0, 0, 0)",
	"currentcolor",
	"inherit",
	"initial"
] );
const partwiseProperties = [ "padding", "margin", "gap", "border-radius" ];
const longhandFor: Record<string, string> = {
	padding: "padding-top",
	margin: "margin-top",
	gap: "row-gap",
	"border-radius": "border-top-left-radius",
	inset: "top"
};

export const declarationsIn = ( cssText: string ) =>
	splitAtTopLevel( cssText, ( character ) => character === ";" ).parts.flatMap( ( part ) => {
		const colon = part.indexOf( ":" );
		return colon === -1 ? [] : [ {
			property: part.slice( 0, colon ).trim(),
			value: part.slice( colon + 1 ).trim()
		} ];
	} );

type References = Map<string, Set<string>>;

type VariableUse = { property: string; value: string; names: string[]; isInherited: boolean };

export type VariableContext = {
	references: References;
	templates: ReadonlyMap<string, readonly string[]>;
};

type VariableRule = { selector: string; uses: VariableUse[]; hasInherited: boolean };

const merge = ( first: References, second: References ): References => {
	const merged: References = new Map( first );
	for ( const [ name, properties ] of second ) {
		merged.set( name, new Set( [ ...merged.get( name ) ?? [], ...properties ] ) );
	}
	return merged;
};

const isRelated = ( declared: string, property: string ) =>
	declared === property
	|| property.startsWith( `${declared}-` )
	|| declared.startsWith( `${property}-` )
	|| ( declared === "inset" && /^(top|right|bottom|left)$/.test( property ) );

const variableUsesIn = ( cssText: string ): VariableUse[] =>
	declarationsIn( cssText ).flatMap( ( { property, value } ) => {
		const names = [ ...value.matchAll( variableReference ) ].flatMap( ( [ , name ] ) =>
			name ? [ name ] : []
		);
		return names.length > 0
			? [ { property, value, names, isInherited: inheritedProperty.test( property ) } ]
			: [];
	} );

const variableRulesOf = ( rules: WalkedRule[] ): VariableRule[] =>
	rules.flatMap( ( { rule, selector } ) => {
		const cssText = styleOf( rule )?.cssText ?? "";
		if ( selector === null || !cssText.includes( "var(" ) ) return [];
		const uses = variableUsesIn( cssText );
		return uses.length > 0
			? [ {
				selector: loosenSelector( selector ),
				uses,
				hasInherited: uses.some( ( use ) => use.isInherited )
			} ]
			: [];
	} );

const variableIndexOf = ( rules: WalkedRule[] ) =>
	createRuleIndex( variableRulesOf( rules ), ( { selector } ) => selector );

export const createVariableIndex = ( rulesFor: RulesFor ) => {
	const indexes = new Map<WalkedRule[], ReturnType<typeof variableIndexOf>>();
	const candidatesFor = ( target: Element ) => {
		const rules = rulesFor( target );
		const index = indexes.get( rules ) ?? variableIndexOf( rules );
		indexes.set( rules, index );
		return index( target );
	};
	const own = new Map<Element, VariableContext>();
	const inheritedChain = new Map<Element, References>();

	const usesOf = ( target: Element, onlyInherited: boolean ) =>
		candidatesFor( target ).flatMap( ( { selector, uses, hasInherited } ) =>
			( onlyInherited && !hasInherited ) || !matchesLoosened( target, selector )
				? []
				: uses.filter( ( use ) => !onlyInherited || use.isInherited )
		);

	const referencesOf = ( uses: VariableUse[] ) => {
		const references: References = new Map();
		for ( const { property, names } of uses ) {
			for ( const name of names ) {
				references.set( name, new Set( [ ...references.get( name ) ?? [], property ] ) );
			}
		}
		return references;
	};

	const templatesOf = ( uses: VariableUse[] ) => {
		const templates = new Map<string, string[]>();
		for ( const { property, value } of uses ) {
			const known = templates.get( property ) ?? [];
			if ( !known.includes( value ) ) templates.set( property, [ ...known, value ] );
		}
		return templates;
	};

	const chainOf = ( element: Element | null ): References => {
		if ( !element ) return new Map();
		const known = inheritedChain.get( element );
		if ( known ) return known;
		const chain = merge(
			referencesOf( usesOf( element, true ) ),
			chainOf( flatParentOf( element ) )
		);
		inheritedChain.set( element, chain );
		return chain;
	};

	return ( element: Element ): VariableContext => {
		const known = own.get( element );
		if ( known ) return known;
		const uses = usesOf( element, false );
		const context = {
			references: merge( referencesOf( uses ), chainOf( flatParentOf( element ) ) ),
			templates: templatesOf( uses )
		};
		own.set( element, context );
		return context;
	};
};

const inlineStyleOf = ( element: Element ) =>
	element instanceof HTMLElement || element instanceof SVGElement ? element.style : null;

export const inlineVariablesOf = ( element: Element ) =>
	[ ...inlineStyleOf( element ) ?? [] ].filter( ( property ) => property.startsWith( "--" ) );

const modernColor = /\b(oklab|oklch|lab|lch)\(([^()]*)\)/g;

const tidyNumber = ( text: string ) => {
	const number = Number( text );
	if ( Number.isNaN( number ) ) return text;
	return Math.abs( number ) < 0.0001 ? "0" : String( Math.round( number * 10000 ) / 10000 );
};

export const tidyColors = ( value: string ) =>
	value.replace(
		modernColor,
		( _color, name: string, inside: string ) =>
			`${name}(${inside.replace( /-?[\d.]+(?:e-?\d+)?/g, tidyNumber )})`
	);

export const createTokenizer = ( tokens: Token[], shadowRoot: ShadowRoot, root: Element ) => {
	const probe = createElement( "div", { "aria-hidden": "true" } );
	probe.style.cssText = "position: fixed; visibility: hidden; pointer-events: none;";
	shadowRoot.append( probe );
	const normalized = new Map<string, string>();
	const used = new Map<string, string>();
	const scopedUsed = new Set<string>();
	const byName = new Map( tokens.map( ( token ) => [ token.name, token ] ) );

	const normalize = ( property: string, value: string ) => {
		const key = `${property}\n${value}`;
		const known = normalized.get( key );
		if ( known !== undefined ) return known;
		probe.style.setProperty( property, value );
		const computed = ( getComputedStyle( probe ).getPropertyValue( property ) ?? "" ).trim();
		probe.style.removeProperty( property );
		normalized.set( key, computed );
		return computed;
	};

	const valueOfName = ( name: string, element: Element ) => {
		const token = byName.get( name );
		return token
			? exportValueOf( token )
			: ( getComputedStyle( element ).getPropertyValue( name ) ?? "" ).trim();
	};

	const referenceTo = ( name: string, value: string ) => {
		used.set( name, value );
		return `var(${name})`;
	};

	const scopedNamesOf = ( element: Element ) => {
		const names = new Set<string>();
		if ( !isFlatWithin( root, element ) ) return names;
		for (
			let current: Element | null = element;
			current;
			current = current === root ? null : flatParentOf( current )
		) {
			inlineVariablesOf( current ).forEach( ( name ) => names.add( name ) );
		}
		return names;
	};

	const isSharedName = ( name: string, element: Element ) => {
		const value = valueOfName( name, element );
		return byName.has( name )
			|| ( valueOfName( name, root ) === value && !value.includes( "var(" ) );
	};

	const authoredValueFor = (
		element: Element,
		property: string,
		value: string,
		templates: readonly string[]
	) => {
		const scoped = scopedNamesOf( element );
		if ( scoped.size === 0 ) return null;
		for ( const template of templates ) {
			const calls = variableNamesIn( template );
			if ( !calls.some( ( name ) => scoped.has( name ) ) ) continue;
			const isResolvable = calls.every( ( name ) =>
				scoped.has( name )
				|| isSharedName( name, element )
				|| ( valueOfName( name, element ) === "" && valueOfName( name, root ) === "" )
			);
			if ( !isResolvable ) continue;
			const resolve = ( text: string ): string =>
				replaceVariables(
					text,
					( { name, fallback } ) =>
						valueOfName( name, element )
						|| ( fallback === null ? "" : resolve( fallback ) )
				);
			const filled = resolve( template );
			if ( !CSS.supports( property, filled ) ) continue;
			if ( normalize( property, filled ) !== normalize( property, value ) ) continue;
			for ( const name of calls ) {
				if ( scoped.has( name ) ) scopedUsed.add( name );
				else if ( valueOfName( name, element ) !== "" ) {
					referenceTo( name, valueOfName( name, element ) );
				}
			}
			return template;
		}
		return null;
	};

	const inlineDeclarationsOf = ( element: Element ) =>
		inlineVariablesOf( element ).filter( ( name ) => scopedUsed.has( name ) ).map( ( name ) => {
			const written = ( inlineStyleOf( element )?.getPropertyValue( name ) ?? "" ).trim()
				?? "";
			const inner = variableNamesIn( written );
			if ( !inner.every( ( innerName ) => isSharedName( innerName, element ) ) ) {
				return `${name}: ${
					( getComputedStyle( element ).getPropertyValue( name ) ?? "" ).trim()
				}`;
			}
			inner.forEach( ( innerName ) =>
				referenceTo( innerName, valueOfName( innerName, element ) )
			);
			return `${name}: ${written}`;
		} );

	const forElement = ( element: Element, { references, templates }: VariableContext ) => {
		const candidates = [ ...references ].flatMap( ( [ name, declaredOn ] ) => {
			const value = valueOfName( name, element );
			const isShared = byName.has( name ) || valueOfName( name, root ) === value;
			return value && isShared && !value.includes( "var(" )
				? [ { name, value, declaredOn } ]
				: [];
		} );
		const isDeclaredFor = ( { declaredOn }: { declaredOn: Set<string> }, property: string ) =>
			[ ...declaredOn ].some( ( declared ) => isRelated( declared, property ) );

		const tokenFor = ( property: string, value: string, declaredFor = property ) => {
			if ( trivialValues.has( value ) ) return null;
			const match = candidates.find( ( candidate ) =>
				isDeclaredFor( candidate, declaredFor )
				&& CSS.supports( property, candidate.value )
				&& normalize( property, candidate.value ) === value
			);
			return match ? referenceTo( match.name, match.value ) : null;
		};

		const spacingScaleFor = ( property: string, value: string, declaredFor = property ) => {
			if ( !spacingProperties.test( property ) ) return null;
			const pixels = Number( /^(-?[\d.]+)px$/.exec( value )?.[1] ?? Number.NaN );
			if ( !pixels ) return null;
			const unit = candidates.find( ( candidate ) =>
				/spacing/.test( candidate.name ) && isDeclaredFor( candidate, declaredFor )
			);
			const unitPixels = unit ? parseFloat( normalize( "padding-top", unit.value ) ) : 0;
			if ( !unit || !unitPixels ) return null;
			const steps = pixels / unitPixels;
			if ( !Number.isInteger( steps * 2 ) ) return null;
			return `calc(${referenceTo( unit.name, unit.value )} * ${steps})`;
		};

		const tokenizePart = ( property: string, part: string, declaredFor: string ) =>
			tokenFor( property, part, declaredFor )
				?? spacingScaleFor( property, part, declaredFor )
				?? part;

		const tokenizeColors = ( property: string, value: string ) =>
			value.replace(
				colorFunction,
				( color ) => tokenFor( "color", normalize( "color", color ), property ) ?? color
			);

		const tokenizeValue = ( property: string, value: string ) => {
			const whole = tokenFor( property, value );
			if ( whole ) return whole;
			if ( partwiseProperties.includes( property ) ) {
				const longhand = longhandFor[property] ?? property;
				return splitAtTopLevel( value, ( character ) => character === " " )
					.parts
					.filter( Boolean )
					.map( ( part ) => tokenizePart( longhand, part, property ) )
					.join( " " );
			}
			return spacingScaleFor( property, value ) ?? tokenizeColors( property, value );
		};

		return ( declaration: string ) => {
			const colon = declaration.indexOf( ":" );
			if ( colon === -1 ) return declaration;
			const property = declaration.slice( 0, colon ).trim();
			const value = declaration.slice( colon + 1 ).replace( /;$/, "" ).trim();
			if ( property.startsWith( "--" ) || property === "content" ) return declaration;
			const authored = authoredValueFor(
				element,
				property,
				value,
				templates.get( property ) ?? []
			);
			if ( authored ) return `${property}: ${authored};`;
			return `${property}: ${tokenizeValue( property, tidyColors( value ) )};`;
		};
	};

	const variables = () => [ ...used ].map( ( [ name, value ] ) => `${name}: ${value};` );

	return {
		forElement,
		variables,
		usedNames: () => [ ...used.keys() ],
		inlineDeclarationsOf,
		destroy: () => probe.remove()
	};
};
