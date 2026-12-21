import type { Variant } from "../../../shared/capture/components";
import { guessName } from "../../../tools/rip/categorize";
import type { Sandbox } from "../../../tools/rip/sandbox";
import { readableClassesOf } from "../../selectors/classNames";
import { declarationsOf } from "../../styles/cssText";

const maxVariants = 6;
const maxCandidates = 300;
const maxComparedCandidates = 60;
const maxSubtree = 40;
const maxChangedParts = 6;
const maxTextLength = 32;
const sides = [ "top", "right", "bottom", "left" ];
const corners = [ "top-left", "top-right", "bottom-right", "bottom-left" ];
const comparedProperties = [
	"background-color",
	"background-image",
	"color",
	...sides.flatMap( ( side ) => [
		`border-${side}-color`,
		`border-${side}-width`,
		`border-${side}-style`,
		`padding-${side}`
	] ),
	...corners.map( ( corner ) => `border-${corner}-radius` ),
	"font-size",
	"font-weight",
	"box-shadow",
	"opacity",
	"text-transform",
	"letter-spacing"
];
const maxDifferenceGroups = { family: 9, size: 4 };
const maxHeightRatio = 1.4;
const familyPrefixLength = 3;

const familyOf = ( className: string ) => {
	const [ prefix = "" ] = className.split( /[-_]/ );
	return prefix.length >= familyPrefixLength ? prefix : className;
};

const isNumbered = ( className: string ) => /[-_]\d+$/.test( className );

const matchOf = ( root: Element, candidate: Element ): keyof typeof maxDifferenceGroups | null => {
	const rootClasses = readableClassesOf( root );
	if ( rootClasses.length === 0 ) {
		const rootHeight = root.getBoundingClientRect().height;
		const height = candidate.getBoundingClientRect().height;
		const ratio = Math.max( rootHeight, height )
			/ Math.max( Math.min( rootHeight, height ), 1 );
		return ratio <= maxHeightRatio ? "size" : null;
	}
	const candidateClasses = readableClassesOf( candidate );
	if ( candidateClasses.some( ( className ) => rootClasses.includes( className ) ) ) {
		return "family";
	}
	const families = new Set(
		rootClasses.filter( ( className ) => !isNumbered( className ) ).map( familyOf )
	);
	return candidateClasses.some( ( className ) =>
			!isNumbered( className ) && families.has( familyOf( className ) )
		)
		? "family"
		: null;
};

const groupOf = ( property: string ) =>
	property.replace( /-(top|right|bottom|left)(-(left|right))?/, "" ).replace(
		/-(color|width|style)$/,
		""
	);

const subtreeOf = ( element: Element ) =>
	[ element, ...element.querySelectorAll( "*" ) ].slice( 0, maxSubtree );

const depthWithin = ( root: Element, element: Element ) => {
	let depth = 0;
	for ( let current = element; current !== root && current.parentElement; ) {
		current = current.parentElement;
		depth++;
	}
	return depth;
};

const signatureOf = ( element: Element ) =>
	[
		element.getAttribute( "role" ) ?? "",
		...subtreeOf( element ).map( ( part ) =>
			`${depthWithin( element, part )}${part.localName}`
		)
	]
		.join( " " );

const textOf = ( element: Element ) => {
	const text = ( element.textContent ?? "" ).replace( /\s+/g, " " ).trim();
	return text.length > maxTextLength ? `${text.slice( 0, maxTextLength - 1 )}` : text;
};

const slug = ( text: string ) =>
	text.toLowerCase().replace( /[^a-z\d]+/g, "-" ).replace( /^-|-$/g, "" );

const nameOf = ( root: Element, candidate: Element, index: number ) => {
	const rootClasses = new Set( readableClassesOf( root ) );
	const distinct = readableClassesOf( candidate ).find( ( className ) =>
		!rootClasses.has( className )
	);
	const cleaned = distinct?.replace( /^(btn|button|is|has)-/, "" );
	const fromLabel = slug( guessName( candidate ) ).slice( 0, 24 );
	return ( cleaned && slug( cleaned ) ) || fromLabel || `variant-${index}`;
};

const isHiddenBorderColor = ( property: string, style: CSSStyleDeclaration ) => {
	const side = /^border-(top|right|bottom|left)-color$/.exec( property )?.[1];
	return side !== undefined
		&& ( style.getPropertyValue( `border-${side}-style` ) === "none"
			|| parseFloat( style.getPropertyValue( `border-${side}-width` ) ) === 0 );
};

const differencesOf = (
	root: CSSStyleDeclaration,
	candidate: CSSStyleDeclaration,
	properties = comparedProperties
) => new Map(
	properties.flatMap( ( property ) => {
		const value = candidate.getPropertyValue( property );
		if ( value === root.getPropertyValue( property ) ) return [];
		return isHiddenBorderColor( property, candidate ) ? [] : [ [ property, value ] as const ];
	} )
);

const svgProperties = [ ...comparedProperties, "fill", "stroke", "width", "height", "display" ];

type PartDifference = { index: number; differences: Map<string, string> };

const partDifferencesOf = ( root: Element, candidate: Element, sandbox: Sandbox ) => {
	const rootParts = subtreeOf( root );
	const candidateParts = subtreeOf( candidate );
	const rootStyles = rootParts.map( ( part ) => getComputedStyle( part ) );
	const candidateStyles = candidateParts.map( ( part ) => getComputedStyle( part ) );
	return rootParts.flatMap( ( part, index ): PartDifference[] => {
		const rootStyle = rootStyles[index];
		const candidateStyle = candidateStyles[index];
		if ( index === 0 || !rootStyle || !candidateStyle ) return [];
		const parentIndex = part.parentElement ? rootParts.indexOf( part.parentElement ) : -1;
		const rootParent = rootStyles[parentIndex];
		const candidateParent = candidateStyles[parentIndex];
		const differences = differencesOf(
			rootStyle,
			candidateStyle,
			part instanceof SVGElement ? svgProperties : comparedProperties
		);
		for ( const [ property, value ] of differences ) {
			const followsParent = rootParent !== undefined
				&& candidateParent !== undefined
				&& value === candidateParent.getPropertyValue( property )
				&& rootStyle.getPropertyValue( property )
					=== rootParent.getPropertyValue( property )
				&& sandbox.isInherited( property, value );
			const followsColor = part.getAttribute( property )?.toLowerCase() === "currentcolor"
				&& value === candidateStyle.color
				&& rootStyle.getPropertyValue( property ) === rootStyle.color;
			if ( followsParent || followsColor ) differences.delete( property );
		}
		return differences.size > 0 ? [ { index, differences } ] : [];
	} );
};

const keyOf = ( differences: Map<string, string>, parts: PartDifference[] ) =>
	JSON.stringify( [
		[ ...differences ],
		...parts.map( ( { index, differences: partDifferences } ) => [
			index,
			[ ...partDifferences ]
		] )
	] );

export type FoundVariant = Omit<Variant, "parts"> & {
	parts: { element: Element; declarations: string[] }[];
};

const lookOf = ( { declarations, parts }: FoundVariant ) =>
	JSON.stringify( [
		declarations,
		...parts.map( ( { element, declarations: partDeclarations } ) => [
			element.localName,
			partDeclarations
		] )
	] );

const sameLook = ( first: FoundVariant, second: FoundVariant ) =>
	first === second
	|| ( lookOf( first ) === lookOf( second )
		&& first.parts.every( ( part, index ) => part.element === second.parts[index]?.element ) );

const isVisible = ( element: Element ) => {
	const { width, height } = element.getBoundingClientRect();
	return width > 0 && height > 0;
};

export const findVariants = (
	root: Element,
	{ sandbox, tokenizeFor, rootClass }: {
		sandbox: Sandbox;
		tokenizeFor: ( element: Element ) => ( declaration: string ) => string;
		rootClass: string;
	}
): FoundVariant[] => {
	const signature = signatureOf( root );
	const rootStyle = getComputedStyle( root );
	const scope = root.getRootNode();
	const searchRoot = scope instanceof ShadowRoot || scope instanceof Document ? scope : document;
	const candidates = [ ...searchRoot.querySelectorAll( root.localName ) ]
		.slice( 0, maxCandidates )
		.filter( ( candidate ) =>
			candidate !== root
			&& !root.contains( candidate )
			&& !candidate.contains( root )
			&& isVisible( candidate )
			&& matchOf( root, candidate ) !== null
			&& signatureOf( candidate ) === signature
		)
		.slice( 0, maxComparedCandidates );
	const groups = new Map<string, {
		candidate: Element;
		differences: Map<string, string>;
		parts: PartDifference[];
		count: number;
		match: keyof typeof maxDifferenceGroups;
	}>();
	for ( const candidate of candidates ) {
		const differences = differencesOf( rootStyle, getComputedStyle( candidate ) );
		const parts = partDifferencesOf( root, candidate, sandbox );
		const key = keyOf( differences, parts );
		const group = groups.get( key );
		if ( group ) group.count++;
		else {
			groups.set( key, {
				candidate,
				differences,
				parts,
				count: 1,
				match: matchOf( root, candidate ) ?? "size"
			} );
		}
	}
	const rootParts = subtreeOf( root );
	return [ ...groups.values() ]
		.filter( ( { differences, parts, match } ) =>
			( differences.size > 0 || parts.length > 0 )
			&& parts.length <= maxChangedParts
			&& new Set( [ ...differences.keys() ].map( groupOf ) ).size
				<= maxDifferenceGroups[match]
		)
		.slice( 0, maxVariants )
		.map( ( { candidate, differences, parts, count }, index ) => {
			const name = nameOf( root, candidate, index + 1 );
			const candidateParts = subtreeOf( candidate );
			return {
				name,
				modifier: `${rootClass}--${name}`,
				count,
				text: textOf( candidate ),
				declarations: declarationsOf( sandbox.compress( differences ), document.baseURI )
					.map( tokenizeFor( candidate ) ),
				parts: parts.flatMap( ( { index: partIndex, differences: partDifferences } ) => {
					const element = rootParts[partIndex];
					const candidatePart = candidateParts[partIndex];
					return element && candidatePart
						? [ {
							element,
							declarations: declarationsOf(
								sandbox.compress( partDifferences ),
								document.baseURI
							)
								.map( tokenizeFor( candidatePart ) )
						} ]
						: [];
				} )
			};
		} )
		.filter( ( variant, index, variants ) =>
			variants.findIndex( ( other ) => sameLook( other, variant ) ) === index
		);
};
