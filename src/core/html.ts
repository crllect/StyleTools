const htmlNamespace = "http://www.w3.org/1999/xhtml";

export const htmlElement = <TagName extends keyof HTMLElementTagNameMap>( tagName: TagName ) =>
	document.createElementNS( htmlNamespace, tagName ) as HTMLElementTagNameMap[TagName];

export const customHtmlElement = ( name: string ) =>
	document.createElementNS( htmlNamespace, name ) as HTMLElement;
