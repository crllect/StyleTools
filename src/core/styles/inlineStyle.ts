const isStyled = ( element: Element ): element is HTMLElement | SVGElement =>
	element instanceof HTMLElement || element instanceof SVGElement;

export const overrideInlineStyle = ( element: Element, overrides: Record<string, string> ) => {
	if ( !isStyled( element ) ) return () => {};
	const saved = element.getAttribute( "style" );
	for ( const [ property, value ] of Object.entries( overrides ) ) {
		element.style.setProperty( property, value, "important" );
	}
	return () => {
		element.setAttribute( "style", saved ?? "" );
		if ( saved === null ) element.removeAttribute( "style" );
	};
};
