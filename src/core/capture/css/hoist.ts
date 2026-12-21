import type { StyleRule } from "../../../shared/capture/components";
import { changesInState, isBaseRule } from "../../../shared/capture/components";
import { variableNamesIn } from "../../styles/variableCalls";
import { flatChildNodesOf, flatChildrenOf, flatParentOf } from "../markup/flatTree";
import { inlineVariablesOf } from "./tokenize";

type HoistNode = { element: Element; className: string; modifier?: string };

const hoistable = [
	"color",
	"font-family",
	"font-size",
	"font-style",
	"font-weight",
	"font-variant",
	"font-feature-settings",
	"letter-spacing",
	"line-height",
	"text-transform",
	"text-rendering",
	"word-spacing",
	"-webkit-font-smoothing"
];
const minRemoved = 2;

const propertyOf = ( declaration: string ) =>
	declaration.slice( 0, declaration.indexOf( ":" ) ).trim();

const hasOwnText = ( element: Element ) =>
	flatChildNodesOf( element ).some( ( child ) =>
		child.nodeType === Node.TEXT_NODE && ( child.textContent ?? "" ).trim() !== ""
	);

const formsLines = ( element: Element ) =>
	!/flex|grid/.test( getComputedStyle( element ).display )
	&& flatChildrenOf( element ).some( ( child ) =>
		getComputedStyle( child ).display.startsWith( "inline" )
	);

const readsOwnVariables = ( element: Element, declaration: string ) => {
	const own = inlineVariablesOf( element );
	return own.length > 0
		&& variableNamesIn( declaration ).some( ( name ) => own.includes( name ) );
};

const hasGeneratedContent = ( element: Element ) =>
	[ "::before", "::after" ].some( ( pseudoElement ) =>
		![ "none", "normal" ].includes( getComputedStyle( element, pseudoElement ).content )
	);

export const hoistInherited = (
	rules: StyleRule[],
	nodes: HoistNode[],
	rootClass: string,
	browserSets: ( element: Element, property: string ) => boolean
) => {
	const declared = new Map<string, Map<string, string>>();
	for ( const rule of rules.filter( isBaseRule ) ) {
		const map = declared.get( rule.className ) ?? new Map<string, string>();
		rule.declarations.forEach( ( declaration ) =>
			map.set( propertyOf( declaration ), declaration )
		);
		declared.set( rule.className, map );
	}
	const nodeOf = new Map( nodes.map( ( node ) => [ node.element, node ] ) );
	const elementsOf = new Map<string, Element[]>();
	nodes.forEach( ( { element, className } ) =>
		elementsOf.set( className, [ ...elementsOf.get( className ) ?? [], element ] )
	);
	const hoisted = new Map<string, string[]>();
	const changedInState = new Set(
		rules
			.filter( changesInState )
			.flatMap( ( rule ) =>
				rule.declarations.map( ( declaration ) =>
					`${rule.className}|${propertyOf( declaration )}`
				)
			)
	);

	const childDeclaration = ( parents: Element[], property: string ) => {
		let found: string | null = null;
		const classes = new Set<string>();
		for ( const parent of parents ) {
			if ( hasOwnText( parent ) || formsLines( parent ) || hasGeneratedContent( parent ) ) {
				return null;
			}
			const children = flatChildrenOf( parent );
			if ( children.length === 0 ) return null;
			for ( const child of children ) {
				const node = nodeOf.get( child );
				if ( !node || node.modifier ) return null;
				const declaration = declared.get( node.className )?.get( property );
				if ( !declaration || ( found !== null && declaration !== found ) ) return null;
				if ( readsOwnVariables( child, declaration ) ) return null;
				found = declaration;
				classes.add( node.className );
			}
		}
		return found !== null && classes.size >= minRemoved ? found : null;
	};

	const seenParents = new Set<string>();
	for ( const { className } of [ ...nodes ].reverse() ) {
		if ( seenParents.has( className ) ) continue;
		seenParents.add( className );
		const parents = elementsOf.get( className ) ?? [];
		const own = declared.get( className ) ?? new Map<string, string>();
		for ( const property of hoistable ) {
			if ( own.has( property ) || changedInState.has( `${className}|${property}` ) ) continue;
			const declaration = childDeclaration( parents, property );
			if ( !declaration ) continue;
			own.set( property, declaration );
			declared.set( className, own );
			hoisted.set( className, [ ...hoisted.get( className ) ?? [], declaration ] );
		}
	}

	const removable = new Map<string, Set<string>>();
	for ( const [ className, map ] of declared ) {
		if ( className === rootClass ) continue;
		const elements = elementsOf.get( className ) ?? [];
		for ( const [ property, declaration ] of map ) {
			if ( !hoistable.includes( property ) || elements.length === 0 ) continue;
			const inherits = elements.every( ( element ) => {
				const parentElement = flatParentOf( element );
				const parent = parentElement ? nodeOf.get( parentElement ) : undefined;
				return parent !== undefined
					&& !readsOwnVariables( element, declaration )
					&& !browserSets( element, property )
					&& !changedInState.has( `${parent.className}|${property}` )
					&& declared.get( parent.className )?.get( property ) === declaration;
			} );
			if ( inherits ) {
				removable.set(
					className,
					new Set( [ ...removable.get( className ) ?? [], property ] )
				);
			}
		}
	}
	if ( hoisted.size === 0 ) return rules;

	return rules.map( ( rule ) => {
		if ( !isBaseRule( rule ) ) return rule;
		const removed = removable.get( rule.className );
		const added = ( hoisted.get( rule.className ) ?? [] ).filter( ( declaration ) =>
			!removed?.has( propertyOf( declaration ) )
		);
		const kept = rule.declarations.filter( ( declaration ) =>
			!removed?.has( propertyOf( declaration ) )
		);
		return { ...rule, declarations: [ ...kept, ...added ] };
	} );
};
