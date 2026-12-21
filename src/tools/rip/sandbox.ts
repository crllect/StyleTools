import { createElement } from "../../ui/dom";

export type Sandbox = ReturnType<typeof createSandbox>;

const defaultsKeyOf = ( element: Element ) =>
	`${element.namespaceURI} ${element.localName} ${element.getAttribute( "type" ) ?? ""} ${
		element.hasAttribute( "href" )
	}`;

export const createSandbox = ( shadowRoot: ShadowRoot ) => {
	const frame = createElement( "iframe", {
		class: "sandbox",
		"aria-hidden": "true",
		tabindex: "-1"
	} );
	shadowRoot.append( frame );
	const sandboxDocument = frame.contentDocument;
	if ( !sandboxDocument ) throw new Error( "Sandbox frame is unavailable" );
	sandboxDocument.open();
	sandboxDocument.write( "<!doctype html><body></body>" );
	sandboxDocument.close();

	const defaultsByKey = new Map<string, Map<string, string>>();
	const inheritanceByProperty = new Map<string, boolean>();
	const parent = sandboxDocument.createElement( "div" );
	const child = sandboxDocument.createElement( "div" );
	const scratch = sandboxDocument.createElement( "div" );
	child.style.display = "none";
	parent.append( child );
	sandboxDocument.body.append( parent );

	const twinOf = ( element: Element ) => {
		const twin = sandboxDocument.createElementNS( element.namespaceURI, element.localName );
		const type = element.getAttribute( "type" );
		if ( type !== null ) twin.setAttribute( "type", type );
		if ( element.hasAttribute( "href" ) ) twin.setAttribute( "href", "#" );
		return twin;
	};

	const readDefaults = ( element: Element ) => {
		const twin = twinOf( element );
		sandboxDocument.body.append( twin );
		const style = getComputedStyle( twin );
		const defaults = new Map(
			[ ...style ].map( ( property ) => [ property, style.getPropertyValue( property ) ] )
		);
		twin.remove();
		return defaults;
	};

	const defaultsFor = ( element: Element ) => {
		const key = defaultsKeyOf( element );
		const defaults = defaultsByKey.get( key ) ?? readDefaults( element );
		defaultsByKey.set( key, defaults );
		return defaults;
	};

	const inheritanceParent = sandboxDocument.createElement( "div" );
	sandboxDocument.body.append( inheritanceParent );
	const inheritsByKey = new Map<string, boolean>();

	const inheritsValue = ( element: Element, property: string, value: string ) => {
		const key = `${defaultsKeyOf( element )}|${property}|${value}`;
		const known = inheritsByKey.get( key );
		if ( known !== undefined ) return known;
		const twin = twinOf( element );
		inheritanceParent.style.setProperty( property, value );
		inheritanceParent.append( twin );
		const parentValue = getComputedStyle( inheritanceParent ).getPropertyValue( property );
		const inherits = parentValue === value
			&& getComputedStyle( twin ).getPropertyValue( property ) === parentValue;
		twin.remove();
		inheritanceParent.style.removeProperty( property );
		inheritsByKey.set( key, inherits );
		return inherits;
	};

	const testInheritance = ( property: string, sampleValue: string ) => {
		const before = getComputedStyle( child ).getPropertyValue( property );
		parent.style.setProperty( property, sampleValue );
		const parentValue = getComputedStyle( parent ).getPropertyValue( property );
		const childValue = getComputedStyle( child ).getPropertyValue( property );
		parent.style.removeProperty( property );
		if ( parentValue === before ) return null;
		return childValue === parentValue;
	};

	const isInherited = ( property: string, sampleValue: string ) => {
		const known = inheritanceByProperty.get( property );
		if ( known !== undefined ) return known;
		const inherits = testInheritance( property, sampleValue );
		if ( inherits === null ) return false;
		inheritanceByProperty.set( property, inherits );
		return inherits;
	};

	const compress = ( declarations: Map<string, string> ) => {
		scratch.style.cssText = "";
		for ( const [ property, value ] of declarations ) {
			scratch.style.setProperty( property, value );
		}
		return scratch.style;
	};

	return { defaultsFor, inheritsValue, isInherited, compress, destroy: () => frame.remove() };
};
