import { isObfuscatedText } from "../../core/elements/properties";
import { readableClassesOf } from "../../core/selectors/classNames";

const maxNameLength = 40;

export const guessName = ( element: Element ) => {
	const label = element.getAttribute( "aria-label" )
		?? element.getAttribute( "alt" )
		?? element.getAttribute( "title" );
	const raw = ( label ?? element.textContent ?? "" ).replace( /\s+/g, " " ).trim();
	const text = isObfuscatedText( element, raw ) ? "" : raw;
	if ( text ) {
		return text.length > maxNameLength ? `${text.slice( 0, maxNameLength - 1 )}` : text;
	}
	return element.id || readableClassesOf( element )[0] || element.localName;
};
