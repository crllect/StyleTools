import type { InteractivePreview } from "../shared/capture/interactivePreview";
import { isInteractivePreview } from "../shared/capture/interactivePreview";

const blockedElements = "script, iframe, frame, object, embed, meta[http-equiv]";
const scriptUrl = /^\s*(javascript|vbscript):/i;

const sanitized = ( markup: string ) => {
	const parsed = new DOMParser().parseFromString( markup, "text/html" );
	parsed.querySelectorAll( blockedElements ).forEach( ( element ) => element.remove() );
	for ( const element of parsed.querySelectorAll( "*" ) ) {
		for ( const { name, value } of [ ...element.attributes ] ) {
			if ( name.startsWith( "on" ) || scriptUrl.test( value ) ) {
				element.removeAttribute( name );
			}
		}
	}
	return `<!doctype html>${parsed.documentElement.outerHTML}`;
};

const render = ( { document: markup, script }: InteractivePreview ) => {
	document.open();
	document.write( sanitized( markup ) );
	document.close();
	if ( !script ) return;
	const element = document.createElement( "script" );
	element.textContent = script;
	document.body.append( element );
};

window.addEventListener( "message", ( event ) => {
	if ( event.source !== window.parent || !isInteractivePreview( event.data ) ) return;
	render( event.data );
} );
