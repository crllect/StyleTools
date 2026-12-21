import { htmlElement } from "../core/html";
export const createElement = <TagName extends keyof HTMLElementTagNameMap>(
	tagName: TagName,
	attributes: Record<string, string> = {},
	...children: (Node | string)[]
) => {
	const element = htmlElement( tagName );
	for ( const [ name, value ] of Object.entries( attributes ) ) {
		element.setAttribute( name, value );
	}
	element.append( ...children );
	return element;
};
