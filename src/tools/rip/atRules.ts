import { flatChildNodesOf, flatElementsOf } from "../../core/capture/markup/flatTree";
import { blockCss, declarationsOf } from "../../core/styles/cssText";
import type { WalkedRule } from "../../core/styles/styleSheets";

const maxElementsCheckedForFonts = 500;

const unquote = ( name: string ) => name.trim().replace( /^["']|["']$/g, "" ).toLowerCase();

type FontUse = {
	weights: Set<number>;
	styles: Set<string>;
	codePoints: Set<number>;
	anyText: boolean;
};

const emptyContents = [ "none", "normal", "\"\"", "''" ];

const generatedContent = ( element: Element ) =>
	[ "::before", "::after" ].some( ( pseudo ) =>
		!emptyContents.includes( getComputedStyle( element, pseudo ).content )
	);

const renderedTextOf = ( element: Element ) => {
	const own = flatChildNodesOf( element )
		.filter( ( node ) => node.nodeType === Node.TEXT_NODE )
		.map( ( node ) => node.textContent ?? "" )
		.join( "" );
	const typed = element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
		? `${element.value}${element.placeholder}`
		: "";
	return `${own}${typed}`.replace( /\s+/g, "" );
};

const styleKind = ( value: string ) =>
	value.startsWith( "italic" ) ? "italic" : value.startsWith( "oblique" ) ? "oblique" : "normal";

const fontUsesBy = ( root: Element ) => {
	const uses = new Map<string, FontUse>();
	const elements = flatElementsOf( root ).slice( 0, maxElementsCheckedForFonts );
	for ( const element of elements ) {
		const style = getComputedStyle( element );
		const text = renderedTextOf( element );
		const anyText = generatedContent( element );
		for ( const family of style.fontFamily.split( "," ).map( unquote ) ) {
			const use = uses.get( family )
				?? { weights: new Set(), styles: new Set(), codePoints: new Set(), anyText: false };
			use.weights.add( Number( style.fontWeight ) || 400 );
			use.styles.add( styleKind( style.fontStyle ) );
			for ( const character of text ) use.codePoints.add( character.codePointAt( 0 ) ?? 0 );
			use.anyText ||= anyText;
			uses.set( family, use );
		}
	}
	return uses;
};

const weightKeywords: Record<string, number> = { normal: 400, bold: 700 };

const weightRangeOf = ( value: string ) => {
	const weights = value.trim().split( /\s+/ ).map( ( part ) =>
		weightKeywords[part] ?? Number( part )
	);
	const [ low = 400, high = low ] = weights.filter( ( weight ) => !Number.isNaN( weight ) );
	return { low, high };
};

const unicodeRangesOf = ( value: string ) =>
	value.split( "," ).flatMap( ( part ) => {
		const range = part.trim().replace( /^u\+/i, "" );
		if ( !range ) return [];
		const [ start = "", end = start ] = range.includes( "?" )
			? [ range.replaceAll( "?", "0" ), range.replaceAll( "?", "f" ) ]
			: range.split( "-" );
		return [ { low: parseInt( start, 16 ), high: parseInt( end, 16 ) } ];
	} );

const faceIsUsed = ( face: CSSFontFaceRule, use: FontUse ) => {
	const { low, high } = weightRangeOf( face.style.getPropertyValue( "font-weight" ) || "400" );
	const style = styleKind( face.style.getPropertyValue( "font-style" ) || "normal" );
	const ranges = unicodeRangesOf( face.style.getPropertyValue( "unicode-range" ) );
	const coversText = ranges.length === 0
		|| use.anyText
		|| [ ...use.codePoints ].some( ( point ) =>
			ranges.some( ( range ) => point >= range.low && point <= range.high )
		);
	return [ ...use.weights ].some( ( weight ) => weight >= low && weight <= high )
		&& use.styles.has( style )
		&& coversText;
};

const familyOf = ( face: CSSFontFaceRule ) =>
	unquote( face.style.getPropertyValue( "font-family" ) );

export const fontFacesFor = ( root: Element, rules: WalkedRule[] ) => {
	const uses = fontUsesBy( root );
	const faces = rules.flatMap( ( { rule, baseUrl } ) =>
		rule instanceof CSSFontFaceRule && uses.has( familyOf( rule ) ) ? [ { rule, baseUrl } ] : []
	);
	const usedFamilies = new Set(
		faces.flatMap( ( { rule } ) => {
			const use = uses.get( familyOf( rule ) );
			return use && faceIsUsed( rule, use ) ? [ familyOf( rule ) ] : [];
		} )
	);
	const hasText = ( use: FontUse | undefined ) =>
		use !== undefined && ( use.anyText || use.codePoints.size > 0 );
	return faces
		.filter( ( { rule } ) => {
			const use = uses.get( familyOf( rule ) );
			if ( !hasText( use ) ) return false;
			return !usedFamilies.has( familyOf( rule ) )
				|| ( use !== undefined && faceIsUsed( rule, use ) );
		} )
		.map( ( { rule, baseUrl } ) =>
			blockCss( "@font-face", declarationsOf( rule.style, baseUrl ) )
		);
};

const keyframesCss = ( rule: CSSKeyframesRule, baseUrl: string ) =>
	blockCss(
		`@keyframes ${rule.name}`,
		[ ...rule.cssRules ].flatMap( ( keyframe ) =>
			keyframe instanceof CSSKeyframeRule
				? [ blockCss( keyframe.keyText, declarationsOf( keyframe.style, baseUrl ) ) ]
				: []
		)
	);

export const keyframesByName = ( names: ReadonlySet<string>, rules: WalkedRule[] ) => {
	const latestByName = new Map<string, string>();
	for ( const { rule, baseUrl } of rules ) {
		if ( rule instanceof CSSKeyframesRule && names.has( rule.name ) ) {
			latestByName.set( rule.name, keyframesCss( rule, baseUrl ) );
		}
	}
	return latestByName;
};

export const propertyRulesNamed = ( names: ReadonlySet<string>, rules: WalkedRule[] ) => {
	const latestByName = new Map<string, string>();
	for ( const { rule } of rules ) {
		if ( rule instanceof CSSPropertyRule && names.has( rule.name ) ) {
			latestByName.set( rule.name, rule.cssText );
		}
	}
	return latestByName;
};
