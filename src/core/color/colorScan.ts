import type { ColorScan, ColorUse, TextPair } from "../../shared/color/colorScan";
import { blendOver, seenTextColorOf, textBackgroundOf } from "../elements/elementExtras";
import { parseCssColor, toHex } from "./cssColor";

const maxElements = 5000;
const minimumAlpha = 0.1;
const sampleLength = 40;

const ownTextOf = ( element: Element ) =>
	[ ...element.childNodes ]
		.filter( ( node ) => node.nodeType === Node.TEXT_NODE )
		.map( ( node ) => node.textContent ?? "" )
		.join( " " )
		.replace( /\s+/g, " " )
		.trim();

const isShown = ( style: CSSStyleDeclaration, rect: DOMRect ) =>
	rect.width > 0
	&& rect.height > 0
	&& style.display !== "none"
	&& style.visibility !== "hidden"
	&& parseFloat( style.opacity ) > 0;

const borderArea = ( style: CSSStyleDeclaration, rect: DOMRect ) =>
	( parseFloat( style.borderTopWidth ) + parseFloat( style.borderBottomWidth ) ) * rect.width
	+ ( parseFloat( style.borderLeftWidth ) + parseFloat( style.borderRightWidth ) ) * rect.height;

const createOpacityChain = () => {
	const known = new Map<Element, number>();
	const opacityOf = ( element: Element ): number => {
		const cached = known.get( element );
		if ( cached !== undefined ) return cached;
		const own = Number.parseFloat( getComputedStyle( element ).opacity );
		const parent = element.parentElement;
		const combined = ( Number.isNaN( own ) ? 1 : own ) * ( parent ? opacityOf( parent ) : 1 );
		known.set( element, combined );
		return combined;
	};
	return opacityOf;
};

export const scanColors = (
	isOurs: ( element: Element ) => boolean,
	countsOpacity = false
): ColorScan => {
	const uses = new Map<string, ColorUse>();
	const pairs = new Map<string, TextPair>();
	const opacityOf = createOpacityChain();

	const add = ( css: string, role: "text" | "background" | "border", weight: number ) => {
		const parsed = parseCssColor( css );
		if ( !parsed || parsed.alpha < minimumAlpha || weight <= 0 ) return null;
		const hex = toHex( parsed.rgb );
		const use = uses.get( hex ) ?? { hex, rgb: parsed.rgb, text: 0, background: 0, border: 0 };
		use[role] += weight;
		uses.set( hex, use );
		return hex;
	};

	const elements = [ document.documentElement, ...document.querySelectorAll( "body, body *" ) ]
		.filter( ( element ) => !isOurs( element ) )
		.slice( 0, maxElements );

	for ( const element of elements ) {
		const style = getComputedStyle( element );
		const rect = element.getBoundingClientRect();
		if ( !isShown( style, rect ) ) continue;
		add( style.backgroundColor, "background", rect.width * rect.height );
		add( style.borderTopColor, "border", borderArea( style, rect ) );
		const text = ownTextOf( element );
		if ( !text ) continue;
		const background = textBackgroundOf( element );
		const opacity = countsOpacity ? opacityOf( element ) : 1;
		if ( !add( blendOver( style.color, background, opacity ), "text", text.length ) ) continue;
		const seen = seenTextColorOf( element );
		if ( !seen ) continue;
		const key = `${seen.hex} ${seen.backgroundHex}`;
		const pair = pairs.get( key ) ?? {
			text: seen.hex,
			background: seen.backgroundHex,
			characters: 0,
			sample: text.slice( 0, sampleLength )
		};
		pair.characters += text.length;
		pairs.set( key, pair );
	}

	return {
		colors: [ ...uses.values() ],
		pairs: [ ...pairs.values() ],
		elements: elements.length
	};
};
