import { shadowRootOf } from "../../frames/shadowRoots";
import { parseComplexSelector, splitSelectorList } from "../../selectors/selectorParsing";
import type { WalkedRule } from "../../styles/styleSheets";
import type { Authored } from "./authored";
import { createAuthored } from "./authored";

type Scope = Document | ShadowRoot;

export type RulesFor = ( element: Element ) => WalkedRule[];

const crossesShadowBoundary = /:host(?![\w-])|:host-context|::slotted|::part/i;
const hostPrefix = ":host";

export const scopeOf = ( element: Element ): Scope => {
	const root = element.getRootNode();
	return root instanceof ShadowRoot ? root : document;
};

const closingParenthesisOf = ( text: string ) => {
	let depth = 0;
	for ( let index = 0; index < text.length; index++ ) {
		const character = text.charAt( index );
		if ( character === "(" ) depth++;
		if ( character === ")" && --depth === 0 ) return index;
	}
	return -1;
};

export const hostSubjectOf = ( complex: string ) => {
	const { compounds } = parseComplexSelector( complex );
	const [ compound = "" ] = compounds;
	if ( compounds.length !== 1 || !compound.startsWith( hostPrefix ) ) return null;
	let rest = compound.slice( hostPrefix.length );
	let subject = "*";
	if ( /^[\w-]/.test( rest ) ) return null;
	if ( rest.startsWith( "(" ) ) {
		const closing = closingParenthesisOf( rest );
		if ( closing < 0 ) return null;
		subject = rest.slice( 1, closing ).trim() || "*";
		rest = rest.slice( closing + 1 );
	}
	return crossesShadowBoundary.test( rest ) ? null : `${subject}${rest}`;
};

const joined = ( parts: string[] ) => ( parts.length > 0 ? parts.join( ", " ) : null );

const subjectCrossesBoundary = ( complex: string ) =>
	crossesShadowBoundary.test( parseComplexSelector( complex ).compounds.at( -1 ) ?? "" );

export const withoutBoundarySelectors = ( selector: string ) =>
	joined( splitSelectorList( selector ).filter( ( part ) => !subjectCrossesBoundary( part ) ) );

export const hostSelectorOf = ( selector: string ) =>
	joined(
		splitSelectorList( selector ).flatMap( ( part ) => {
			const subject = hostSubjectOf( part );
			return subject ? [ subject ] : [];
		} )
	);

const withSelector = ( walked: WalkedRule, selector: string | null ) =>
	selector === walked.selector ? walked : { ...walked, selector };

const memoized = <Key, Value>( make: ( key: Key ) => Value ) => {
	const known = new Map<Key, Value>();
	return ( key: Key ) => {
		if ( known.has( key ) ) return known.get( key ) as Value;
		const made = make( key );
		known.set( key, made );
		return made;
	};
};

export const createScopedRules = ( rules: WalkedRule[] ): RulesFor => {
	const byScope = new Map<Scope, WalkedRule[]>();
	for ( const walked of rules ) {
		byScope.set( walked.root, [ ...byScope.get( walked.root ) ?? [], walked ] );
	}
	const ownRulesOf = memoized( ( scope: Scope ) =>
		( byScope.get( scope ) ?? [] ).flatMap( ( walked ) => {
			if ( walked.selector === null ) return [ walked ];
			const selector = withoutBoundarySelectors( walked.selector );
			return selector ? [ withSelector( walked, selector ) ] : [];
		} )
	);
	const hostRulesOf = memoized( ( shadowRoot: ShadowRoot ) =>
		( byScope.get( shadowRoot ) ?? [] ).flatMap( ( walked ) => {
			const selector = walked.selector === null ? null : hostSelectorOf( walked.selector );
			return selector ? [ withSelector( walked, selector ) ] : [];
		} )
	);
	const withHostRules = memoized( ( shadowRoot: ShadowRoot ) => [
		...hostRulesOf( shadowRoot ),
		...ownRulesOf( scopeOf( shadowRoot.host ) )
	] );
	return ( element ) => {
		const shadowRoot = shadowRootOf( element );
		return shadowRoot && hostRulesOf( shadowRoot ).length > 0
			? withHostRules( shadowRoot )
			: ownRulesOf( scopeOf( element ) );
	};
};

export const createScopedAuthored = ( rulesFor: RulesFor, isComplete: boolean ): Authored => {
	const authoredOf = memoized( ( rules: WalkedRule[] ) => createAuthored( rules, isComplete ) );
	const authoredFor = ( element: Element ) => authoredOf( rulesFor( element ) );
	return {
		isComplete,
		declared: ( element, pseudoElement ) =>
			authoredFor( element ).declared( element, pseudoElement ),
		stateDeclared: ( element ) => authoredFor( element ).stateDeclared( element ),
		has: ( element, property, pseudoElement ) =>
			authoredFor( element ).has( element, property, pseudoElement )
	};
};

export const scopesWithin = ( elements: Element[] ) =>
	new Set<Scope>( [ document, ...elements.map( scopeOf ) ] );
