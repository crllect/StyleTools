import type { PageSvg } from "../../../shared/capture/components";
import { sendRequest } from "../../../shared/protocol";
import { allElements } from "../../frames/shadowRoots";
import { readableClassesOf, withoutBuildHash } from "../../selectors/classNames";
import { flatElementsOf } from "./flatTree";

export type PresentationOptions = {
	parentStyle?: CSSStyleDeclaration | null;
	isAuthored: ( element: Element, property: string ) => boolean;
};

const inheritedPresentation: Record<string, string> = {
	fill: "rgb(0, 0, 0)",
	stroke: "none",
	"stroke-width": "1px",
	"stroke-linecap": "butt",
	"stroke-linejoin": "miter",
	"stroke-miterlimit": "4",
	"stroke-dasharray": "none",
	"stroke-dashoffset": "0px",
	"fill-opacity": "1",
	"stroke-opacity": "1",
	"fill-rule": "nonzero",
	"clip-rule": "nonzero"
};

const ownPresentation: Record<string, string> = {
	opacity: "1",
	"stop-color": "rgb(0, 0, 0)",
	"stop-opacity": "1",
	"flood-color": "rgb(0, 0, 0)",
	"flood-opacity": "1",
	"lighting-color": "rgb(255, 255, 255)"
};

const textPresentation: Record<string, string> = {
	"font-family": "",
	"font-size": "",
	"font-weight": "400",
	"letter-spacing": "normal",
	"text-anchor": "start",
	"dominant-baseline": "auto"
};

const textElements = [ "text", "tspan", "textPath" ];

const inheritedFor = ( element: Element ): Record<string, string> =>
	textElements.includes( element.localName )
		? { ...inheritedPresentation, ...textPresentation }
		: inheritedPresentation;

export const bakePresentation = (
	source: Element,
	target: Element,
	{ parentStyle, isAuthored }: PresentationOptions
) => {
	const style = getComputedStyle( source );
	const context = parentStyle === undefined
		? source.parentElement ? getComputedStyle( source.parentElement ) : null
		: parentStyle;
	const keepsAttribute = ( property: string ) =>
		source.hasAttribute( property ) && !isAuthored( source, property );
	const write = ( property: string, value: string ) => {
		if ( value && !keepsAttribute( property ) ) target.setAttribute( property, value );
	};
	for ( const [ property, initialValue ] of Object.entries( inheritedFor( source ) ) ) {
		const value = style.getPropertyValue( property );
		const inheritedValue = context ? context.getPropertyValue( property ) : initialValue;
		if ( value !== inheritedValue ) write( property, value );
	}
	for ( const [ property, initialValue ] of Object.entries( ownPresentation ) ) {
		const value = style.getPropertyValue( property );
		if ( value !== initialValue ) write( property, value );
	}
};

export type IsAuthored = ( element: Element, property: string ) => boolean;

export type ReferencesOf = ( element: Element ) => string[];

const svgNamespace = "http://www.w3.org/2000/svg";
const xlinkNamespace = "http://www.w3.org/1999/xlink";
const urlReference = /url\(\s*["']?([^"')#]*)#([^"')\s]+)["']?\s*\)/g;
const referencingProperties = [
	"fill",
	"stroke",
	"mask",
	"clip-path",
	"filter",
	"marker-start",
	"marker-mid",
	"marker-end",
	"mask-image",
	"offset-path",
	"shape-outside"
];
const generatedPseudoElements = [ "::before", "::after" ];

const isThisDocument = ( address: string ) =>
	address === "" || address === location.href.split( "#" )[0];

const idsInUrls = ( value: string | null ) =>
	[ ...( value ?? "" ).matchAll( urlReference ) ].flatMap( ( [ , address = "", id ] ) =>
		id && isThisDocument( address ) ? [ id ] : []
	);

const idsInStyle = ( style: CSSStyleDeclaration ) =>
	referencingProperties.flatMap( ( property ) =>
		idsInUrls( style.getPropertyValue( property ) )
	);

const generatesContent = ( style: CSSStyleDeclaration ) =>
	![ "none", "normal" ].includes( style.content );

const isLinkAttribute = ( name: string ) => name === "href" || name === "xlink:href";

const referencedIds = ( element: Element ) => {
	const ids: string[] = [];
	if ( element instanceof SVGElement ) {
		for ( const { name, value } of element.attributes ) {
			if ( isLinkAttribute( name ) && value?.startsWith( "#" ) ) ids.push( value.slice( 1 ) );
			ids.push( ...idsInUrls( value ) );
		}
	}
	ids.push( ...idsInStyle( getComputedStyle( element ) ) );
	for ( const pseudoElement of generatedPseudoElements ) {
		const style = getComputedStyle( element, pseudoElement );
		if ( generatesContent( style ) ) ids.push( ...idsInStyle( style ) );
	}
	return ids;
};

export const memoizedReferences = (): ReferencesOf => {
	const known = new Map<Element, string[]>();
	return ( element ) => {
		const cached = known.get( element );
		if ( cached ) return cached;
		const ids = referencedIds( element );
		known.set( element, ids );
		return ids;
	};
};

const subtreeOf = ( element: Element ) => [ element, ...element.querySelectorAll( "*" ) ];

const outermostOf = ( elements: Element[] ) =>
	elements.filter( ( element ) =>
		!elements.some( ( other ) => other !== element && other.contains( element ) )
	);

export const outsideDefinitionsFor = ( elements: Element[], referencesOf: ReferencesOf ) => {
	const [ root ] = elements;
	const inside = new Set( elements );
	const found = new Map<string, Element>();
	const pending = [ ...elements ];
	for ( let element = pending.pop(); element; element = pending.pop() ) {
		const scope = element.getRootNode();
		if ( !( scope instanceof Document || scope instanceof ShadowRoot ) ) continue;
		for ( const id of referencesOf( element ) ) {
			const target = found.has( id ) ? null : scope.getElementById( id );
			if ( !target || inside.has( target ) || ( root && target.contains( root ) ) ) continue;
			found.set( id, target );
			pending.push( ...subtreeOf( target ) );
		}
	}
	return outermostOf( [ ...found.values() ] );
};

const pairsOf = ( original: Element, copy: Element ) => {
	const copies = subtreeOf( copy );
	return subtreeOf( original ).flatMap( ( element, index ) => {
		const target = copies[index];
		return target ? [ { original: element, copy: target } ] : [];
	} );
};

export const bakedDefinitionOf = ( definition: Element, isAuthored: IsAuthored ) => {
	const copy = definition.cloneNode( true );
	if ( !( copy instanceof Element ) ) return null;
	for ( const pair of pairsOf( definition, copy ) ) {
		if ( pair.original instanceof SVGElement ) {
			bakePresentation( pair.original, pair.copy, { isAuthored } );
		}
		pair.copy.removeAttribute( "class" );
	}
	return copy;
};

export const definitionsElementOf = ( definitions: Element[] ) => {
	const defs = document.createElementNS( svgNamespace, "defs" );
	defs.append( ...definitions );
	return defs;
};

const linkOf = ( element: Element ) =>
	element.getAttribute( "href" )
		?? element.getAttributeNS( xlinkNamespace, "href" )
		?? element.getAttribute( "xlink:href" )
		?? "";

export const pointLinkAt = ( element: Element, href: string ) => {
	element.removeAttributeNS( xlinkNamespace, "href" );
	element.removeAttribute( "xlink:href" );
	element.setAttribute( "href", href );
};

type ExternalReference = { file: string; id: string };

const externalReferenceOf = ( use: Element ): ExternalReference | null => {
	const link = linkOf( use );
	if ( !link || link.startsWith( "#" ) || !URL.canParse( link, document.baseURI ) ) return null;
	const url = new URL( link, document.baseURI );
	const id = decodeURIComponent( url.hash.slice( 1 ) );
	url.hash = "";
	return id && /^https?:$/.test( url.protocol ) && !isThisDocument( url.href )
		? { file: url.href, id }
		: null;
};

const spriteTimeoutMs = 4000;
const maxSpriteFiles = 20;
const maxExternalSymbols = 200;

const spriteTextOf = async ( file: string ) => {
	try {
		if ( new URL( file ).origin === location.origin ) {
			const response = await fetch( file, {
				credentials: "include",
				signal: AbortSignal.timeout( spriteTimeoutMs )
			} );
			if ( response.ok ) return await response.text();
		}
		return window === window.top
			? await sendRequest( { type: "fetchSource", url: file } )
			: null;
	} catch {
		return null;
	}
};

const parsedSprite = ( text: string | null ) => {
	if ( !text ) return null;
	try {
		const parsed = new DOMParser().parseFromString( text, "image/svg+xml" );
		return parsed.querySelector( "parsererror" ) ? null : parsed;
	} catch {
		return null;
	}
};

export type SpriteLoader = ( file: string ) => Promise<Document | null>;

export const createSpriteLoader = (): SpriteLoader => {
	const loaded = new Map<string, Promise<Document | null>>();
	return ( file ) => {
		const known = loaded.get( file );
		if ( known ) return known;
		const loading = loaded.size < maxSpriteFiles
			? spriteTextOf( file ).then( parsedSprite )
			: Promise.resolve( null );
		loaded.set( file, loading );
		return loading;
	};
};

const localIdsIn = ( element: Element ) =>
	subtreeOf( element ).flatMap( ( part ) =>
		[ ...part.attributes ].flatMap( ( { name, value } ) => [
			...( isLinkAttribute( name ) && value.startsWith( "#" ) ? [ value.slice( 1 ) ] : [] ),
			...idsInUrls( value )
		] )
	);

const definitionClosureOf = ( sprite: Document, id: string ) => {
	const found = new Map<string, Element>();
	const pending = [ id ];
	for ( let next = pending.pop(); next !== undefined; next = pending.pop() ) {
		const element = found.has( next ) ? null : sprite.getElementById( next );
		if ( !element ) continue;
		found.set( next, element );
		pending.push( ...localIdsIn( element ) );
	}
	return outermostOf( [ ...found.values() ] );
};

const localReference = /url\(\s*(["']?)#([^"')\s]+)\1\s*\)/g;

const withRenamedReferences = ( element: Element, renamed: ReadonlyMap<string, string> ) => {
	for ( const part of subtreeOf( element ) ) {
		for ( const { name, value } of [ ...part.attributes ] ) {
			if ( name === "id" ) {
				part.setAttribute( "id", renamed.get( value ) ?? value );
			} else if ( isLinkAttribute( name ) && value.startsWith( "#" ) ) {
				pointLinkAt( part, `#${renamed.get( value.slice( 1 ) ) ?? value.slice( 1 )}` );
			} else if ( value.includes( "url(" ) ) {
				part.setAttribute(
					name,
					value.replace(
						localReference,
						( _match, quote: string, id: string ) =>
							`url(${quote}#${renamed.get( id ) ?? id}${quote})`
					)
				);
			}
		}
	}
	return element;
};

const withoutScripts = ( element: Element ) => {
	element.querySelectorAll( "script, foreignObject" ).forEach( ( part ) => part.remove() );
	for ( const part of subtreeOf( element ) ) {
		for ( const { name } of [ ...part.attributes ] ) {
			if ( name.startsWith( "on" ) ) part.removeAttribute( name );
		}
	}
	return element;
};

const uniqueIdOf = ( id: string, taken: Set<string> ) => {
	let candidate = id;
	for ( let count = 2; taken.has( candidate ); count++ ) candidate = `${id}-${count}`;
	taken.add( candidate );
	return candidate;
};

export type ExternalSymbols = { hrefOf: ReadonlyMap<Element, string>; definitions: Element[] };

export const noExternalSymbols: ExternalSymbols = { hrefOf: new Map(), definitions: [] };

export const externalSymbolsOf = async (
	root: Element,
	loadSprite: SpriteLoader = createSpriteLoader()
): Promise<ExternalSymbols> => {
	const elements = flatElementsOf( root );
	const uses = elements.flatMap( ( element ) => {
		const reference = element.localName === "use" ? externalReferenceOf( element ) : null;
		return reference ? [ { use: element, reference } ] : [];
	} );
	if ( uses.length === 0 ) return noExternalSymbols;
	const taken = new Set( elements.flatMap( ( element ) => element.id ? [ element.id ] : [] ) );
	const hrefOf = new Map<Element, string>();
	const definitions: Element[] = [];
	const importedIds = new Map<string, string>();
	for ( const { use, reference } of uses ) {
		const key = `${reference.file}#${reference.id}`;
		const known = importedIds.get( key );
		if ( known ) {
			hrefOf.set( use, `#${known}` );
			continue;
		}
		const sprite = importedIds.size < maxExternalSymbols
			? await loadSprite( reference.file )
			: null;
		const closure = sprite ? definitionClosureOf( sprite, reference.id ) : [];
		if ( closure.length === 0 ) continue;
		const renamed = new Map<string, string>();
		for ( const definition of closure ) {
			for ( const part of subtreeOf( definition ) ) {
				if ( part.id && !renamed.has( part.id ) ) {
					renamed.set( part.id, uniqueIdOf( part.id, taken ) );
				}
			}
		}
		closure.forEach( ( definition ) =>
			definitions.push(
				withRenamedReferences(
					withoutScripts( document.importNode( definition, true ) ),
					renamed
				)
			)
		);
		const imported = renamed.get( reference.id ) ?? reference.id;
		importedIds.set( key, imported );
		hrefOf.set( use, `#${imported}` );
	}
	return { hrefOf, definitions };
};

const removedSvgContent = "script, style, foreignObject";

const bakedCloneOf = ( svg: SVGSVGElement ) => {
	const clone = svg.cloneNode( true );
	if ( !( clone instanceof SVGSVGElement ) ) return null;
	pairsOf( svg, clone ).forEach( ( { original, copy }, index ) => {
		bakePresentation( original, copy, {
			...( index === 0 ? { parentStyle: null } : {} ),
			isAuthored: () => true
		} );
		copy.removeAttribute( "class" );
		copy.removeAttribute( "style" );
		for ( const { name } of [ ...copy.attributes ] ) {
			if ( name.startsWith( "on" ) ) copy.removeAttribute( name );
		}
	} );
	return clone;
};

const roundedSizeOf = ( element: Element ) => {
	const { width, height } = element.getBoundingClientRect();
	return { width: Math.round( width ), height: Math.round( height ) };
};

const ensureStandalone = ( svg: SVGSVGElement, clone: Element ) => {
	const { width, height } = roundedSizeOf( svg );
	clone.setAttribute( "xmlns", svgNamespace );
	if ( !clone.hasAttribute( "viewBox" ) ) {
		clone.setAttribute( "viewBox", `0 0 ${width} ${height}` );
	}
	if ( !clone.hasAttribute( "width" ) ) clone.setAttribute( "width", String( width ) );
	if ( !clone.hasAttribute( "height" ) ) clone.setAttribute( "height", String( height ) );
};

export const standaloneSvg = async (
	svg: SVGSVGElement,
	loadSprite: SpriteLoader = createSpriteLoader()
) => {
	const clone = bakedCloneOf( svg );
	if ( !clone ) return null;
	const external = await externalSymbolsOf( svg, loadSprite );
	for ( const { original, copy } of pairsOf( svg, clone ) ) {
		const href = external.hrefOf.get( original );
		if ( href ) pointLinkAt( copy, href );
	}
	const outside = outsideDefinitionsFor( subtreeOf( svg ), memoizedReferences() ).flatMap( (
		definition
	) => bakedDefinitionOf( definition, () => true ) ?? [] );
	const definitions = [ ...outside, ...external.definitions ];
	if ( definitions.length > 0 ) clone.append( definitionsElementOf( definitions ) );
	clone.querySelectorAll( removedSvgContent ).forEach( ( element ) => element.remove() );
	ensureStandalone( svg, clone );
	return new XMLSerializer().serializeToString( clone );
};

const maxPageSvgs = 200;
const maxScannedSvgs = 2000;
const maxNameLength = 40;

const slugOf = ( text: string ) =>
	text
		.toLowerCase()
		.replace( /[^a-z\d]+/g, "-" )
		.replace( /^-|-$/g, "" )
		.slice( 0, maxNameLength )
		.replace( /-$/, "" );

const svgNameOf = ( svg: SVGSVGElement ) => {
	const candidates = [
		svg.getAttribute( "aria-label" ),
		svg.querySelector( "title" )?.textContent,
		svg.id,
		...[ svg, svg.parentElement ].flatMap( ( element ) =>
			element ? readableClassesOf( element ).map( withoutBuildHash ) : []
		)
	];
	return candidates.map( ( candidate ) => slugOf( candidate ?? "" ) ).find( Boolean ) ?? "icon";
};

const isOutermostRendered = ( element: Element ): element is SVGSVGElement => {
	if ( !( element instanceof SVGSVGElement ) || element.parentElement?.closest( "svg" ) ) {
		return false;
	}
	const { width, height } = element.getBoundingClientRect();
	return width > 0 && height > 0;
};

const uniqueNameOf = ( name: string, taken: Set<string> ) => {
	let candidate = name;
	for ( let count = 2; taken.has( candidate ); count++ ) candidate = `${name}-${count}`;
	taken.add( candidate );
	return candidate;
};

export const pageSvgs = async (): Promise<PageSvg[]> => {
	const loadSprite = createSpriteLoader();
	const byMarkup = new Map<string, PageSvg>();
	const names = new Set<string>();
	const svgs = allElements().filter( isOutermostRendered ).slice( 0, maxScannedSvgs );
	for ( const svg of svgs ) {
		const markup = await standaloneSvg( svg, loadSprite );
		if ( !markup ) continue;
		const known = byMarkup.get( markup );
		if ( known ) {
			known.count++;
			continue;
		}
		if ( byMarkup.size >= maxPageSvgs ) continue;
		byMarkup.set( markup, {
			name: uniqueNameOf( svgNameOf( svg ), names ),
			markup,
			...roundedSizeOf( svg ),
			count: 1
		} );
	}
	return [ ...byMarkup.values() ];
};
