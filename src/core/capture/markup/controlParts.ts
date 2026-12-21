import type { StyleRule } from "../../../shared/capture/components";
import { splitSelectorList } from "../../selectors/selectorParsing";
import { declarationsOf } from "../../styles/cssText";
import type { WalkedRule } from "../../styles/styleSheets";
import { styleOf } from "../../styles/styleSheets";

const controlPseudoElements = [
	"::-webkit-slider-thumb",
	"::-webkit-slider-runnable-track",
	"::-moz-range-thumb",
	"::-moz-range-track",
	"::-moz-range-progress",
	"::-webkit-inner-spin-button",
	"::-webkit-outer-spin-button",
	"::-webkit-search-cancel-button",
	"::-webkit-color-swatch",
	"::-webkit-color-swatch-wrapper",
	"::file-selector-button",
	"::-webkit-file-upload-button",
	"::placeholder"
];
const statePseudoClass =
	/:(hover|active|focus|focus-visible|focus-within|disabled|checked)(?![\w-])/;
const variableReference = /var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\)[^()]*)*))?\)/g;

const sliderParts = [
	"::-webkit-slider-thumb",
	"::-webkit-slider-runnable-track",
	"::-moz-range-thumb",
	"::-moz-range-track",
	"::-moz-range-progress"
];
const spinParts = [ "::-webkit-inner-spin-button", "::-webkit-outer-spin-button" ];
const fileParts = [ "::file-selector-button", "::-webkit-file-upload-button" ];
const colorParts = [ "::-webkit-color-swatch", "::-webkit-color-swatch-wrapper" ];
const placeholderPart = [ "::placeholder" ];
const textTypes = [ "text", "email", "url", "tel", "password", "search", "number" ];

const partsFor = ( element: HTMLInputElement | HTMLTextAreaElement ) => {
	const placeholder = element.placeholder ? placeholderPart : [];
	if ( element instanceof HTMLTextAreaElement ) return placeholder;
	const { type } = element;
	if ( type === "range" ) return sliderParts;
	if ( type === "file" ) return fileParts;
	if ( type === "color" ) return colorParts;
	if ( type === "number" ) return [ ...spinParts, ...placeholder ];
	if ( type === "search" ) return [ "::-webkit-search-cancel-button", ...placeholder ];
	return textTypes.includes( type ) ? placeholder : [];
};

const pseudoElementIn = ( selector: string ) =>
	controlPseudoElements.find( ( pseudoElement ) => selector.includes( pseudoElement ) ) ?? null;

const matchesBase = ( element: Element, selector: string, pseudoElement: string ) => {
	const base = selector.replace( pseudoElement, "" ).trim() || "*";
	try {
		return element.matches( base );
	} catch {
		return false;
	}
};

const resolveVariables = ( declaration: string, element: Element ) => {
	const style = getComputedStyle( element );
	let resolved = declaration;
	for ( let pass = 0; pass < 4 && resolved.includes( "var(" ); pass++ ) {
		resolved = resolved.replace(
			variableReference,
			( match, name: string, fallback: string | undefined ) =>
				( style.getPropertyValue( name ) ?? "" ).trim() || fallback?.trim() || match
		);
	}
	return resolved;
};

const propertyOf = ( declaration: string ) =>
	declaration.slice( 0, declaration.indexOf( ":" ) ).trim();

export const controlPartRulesOf = (
	element: Element,
	className: string,
	rules: WalkedRule[]
): StyleRule[] => {
	if ( !( element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement ) ) {
		return [];
	}
	const allowed = partsFor( element );
	const byPseudoElement = new Map<string, Map<string, string>>();
	for ( const { rule, selector, baseUrl } of rules ) {
		const style = styleOf( rule );
		if ( !style || selector === null ) continue;
		for ( const part of splitSelectorList( selector ) ) {
			const pseudoElement = pseudoElementIn( part );
			if ( !pseudoElement || statePseudoClass.test( part ) ) continue;
			if ( !allowed.includes( pseudoElement ) ) continue;
			if ( !matchesBase( element, part, pseudoElement ) ) continue;
			const declarations = byPseudoElement.get( pseudoElement ) ?? new Map<string, string>();
			for ( const declaration of declarationsOf( style, baseUrl ) ) {
				declarations.set(
					propertyOf( declaration ),
					resolveVariables( declaration, element )
				);
			}
			byPseudoElement.set( pseudoElement, declarations );
		}
	}
	return [ ...byPseudoElement ].map( ( [ pseudoElement, declarations ] ) => ( {
		state: "default",
		className,
		pseudoElement,
		declarations: [ ...declarations.values() ]
	} ) );
};
