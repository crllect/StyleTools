import { containingShadowRoot, hostChainOf, shadowRootOf } from "../frames/shadowRoots";

type Scope = Document | ShadowRoot;

const scopeOf = ( element: Element ): Scope => containingShadowRoot( element ) ?? document;

const isUnique = ( scope: Scope, selector: string ) =>
	scope.querySelectorAll( selector ).length === 1;

const idSelectorOf = ( element: Element ) => ( element.id ? `#${CSS.escape( element.id )}` : null );

export const createSelectors = ( classesOf: ( element: Element ) => string[] ) => {
	const classSelectorOf = ( element: Element ) =>
		classesOf( element ).map( ( className ) => `.${CSS.escape( className )}` ).join( "" );

	const maxIdLength = 32;

	const readableIdOf = ( element: Element ) =>
		element.id && element.id.length <= maxIdLength && !/\d{4,}|[:]/.test( element.id )
			? `#${CSS.escape( element.id )}`
			: "";

	const shortNameOf = ( element: Element ) =>
		`${element.localName}${readableIdOf( element )}${classSelectorOf( element )}`;

	const stepFor = ( element: Element ) => {
		const compound = `${element.localName}${classSelectorOf( element )}`;
		const siblings = [
			...( element.parentElement ?? containingShadowRoot( element ) ?? document ).children
		];
		const isAmbiguous =
			siblings.filter( ( sibling ) => sibling.matches( compound ) ).length > 1;
		return isAmbiguous ? `${compound}:nth-child(${siblings.indexOf( element ) + 1})` : compound;
	};

	const selectorFor = ( element: Element ) => {
		const scope = scopeOf( element );
		const steps: string[] = [];
		for ( let current: Element | null = element; current; current = current.parentElement ) {
			const idSelector = idSelectorOf( current );
			steps.unshift(
				idSelector && isUnique( scope, idSelector ) ? idSelector : stepFor( current )
			);
			if ( isUnique( scope, steps.join( " > " ) ) ) break;
		}
		return steps.join( " > " );
	};

	const deepSelectorFor = ( element: Element ) =>
		[ ...hostChainOf( element ), element ].map( selectorFor ).join( " ▸ " );

	return { shortNameOf, selectorFor, deepSelectorFor };
};

export const resolveDeepSelector = ( deepSelector: string ) => {
	let scope: Document | ShadowRoot | null = document;
	let element: Element | null = null;
	for ( const step of deepSelector.split( " ▸ " ) ) {
		element = scope?.querySelector( step ) ?? null;
		scope = element ? shadowRootOf( element ) : null;
	}
	return element;
};
