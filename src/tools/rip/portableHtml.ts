import { absolutizeCssUrls } from "../../core/styles/cssText";

const removedElements = "script, noscript, template:not([shadowrootmode])";
const urlAttributes = [ "src", "href", "xlink:href", "poster", "action" ];
const eventHandlerPrefix = "on";

const absolutize = (
	url: string
) => ( URL.canParse( url, document.baseURI ) ? new URL( url, document.baseURI ).href : url );

const absolutizeSourceSet = ( sourceSet: string ) =>
	sourceSet
		.split( "," )
		.map( ( candidate ) => {
			const [ url = "", ...descriptors ] = candidate.trim().split( /\s+/ );
			return [ absolutize( url ), ...descriptors ].join( " " );
		} )
		.join( ", " );

export const makeAttributesPortable = ( element: Element ) => {
	for ( const { name, value } of [ ...element.attributes ] ) {
		if ( name.startsWith( eventHandlerPrefix ) ) element.removeAttribute( name );
		else if ( urlAttributes.includes( name ) && !value.startsWith( "#" ) ) {
			element.setAttribute( name, absolutize( value ) );
		} else if ( name === "srcset" ) element.setAttribute( name, absolutizeSourceSet( value ) );
		else if ( name === "style" ) {
			element.setAttribute( name, absolutizeCssUrls( value, document.baseURI ) );
		}
	}
};

export const makePortable = ( clone: Element ) => {
	clone.querySelectorAll( removedElements ).forEach( ( element ) => element.remove() );
	for ( const element of [ clone, ...clone.querySelectorAll( "*" ) ] ) {
		makeAttributesPortable( element );
	}
	return clone;
};
