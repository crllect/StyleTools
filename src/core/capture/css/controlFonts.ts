import type { StyleRule } from "../../../shared/capture/components";
import { changesInState, isBaseRule } from "../../../shared/capture/components";
import { flatParentOf } from "../markup/flatTree";

type FontNode = { element: Element; className: string };

const controlTags = [ "button", "input", "select", "textarea" ];
const fontProperties = [
	"font-family",
	"font-size",
	"font-style",
	"font-weight",
	"font-stretch",
	"font-variant",
	"line-height"
];
const minRemoved = 2;

const propertyOf = ( declaration: string ) =>
	declaration.slice( 0, declaration.indexOf( ":" ) ).trim();

const resetCssOf = ( tags: string[] ) => `${tags.join( ",\n" )} {\n\tfont: inherit;\n}`;

export const inheritControlFonts = ( rules: StyleRule[], nodes: FontNode[], root: Element ) => {
	const declared = new Map<string, Set<string>>();
	for ( const rule of rules.filter( isBaseRule ) ) {
		const properties = declared.get( rule.className ) ?? new Set<string>();
		rule.declarations.forEach( ( declaration ) => properties.add( propertyOf( declaration ) ) );
		declared.set( rule.className, properties );
	}
	const changedInState = new Set(
		rules
			.filter( changesInState )
			.flatMap( ( rule ) =>
				rule.declarations.map( ( declaration ) =>
					`${rule.className}|${propertyOf( declaration )}`
				)
			)
	);
	const classOf = new Map( nodes.map( ( node ) => [ node.element, node.className ] ) );
	const controls = nodes.filter( ( { element } ) =>
		element !== root && controlTags.includes( element.localName )
	);

	const inheritsSame = ( node: FontNode, property: string ) => {
		const parent = flatParentOf( node.element );
		const parentClass = parent ? classOf.get( parent ) : undefined;
		if ( !parent || !parentClass || changedInState.has( `${parentClass}|${property}` ) ) {
			return false;
		}
		return getComputedStyle( node.element ).getPropertyValue( property )
			=== getComputedStyle( parent ).getPropertyValue( property );
	};

	const resetTags = controlTags.filter( ( tag ) => {
		const ofTag = controls.filter( ( { element } ) => element.localName === tag );
		return ofTag.length > 0
			&& ofTag.every( ( node ) =>
				fontProperties.every( ( property ) =>
					inheritsSame( node, property )
					|| declared.get( node.className )?.has( property )
				)
			);
	} );
	const elementsOf = new Map<string, FontNode[]>();
	nodes.forEach( ( node ) =>
		elementsOf.set( node.className, [ ...elementsOf.get( node.className ) ?? [], node ] )
	);
	const removable = new Map<string, Set<string>>();
	for ( const [ className, members ] of elementsOf ) {
		if ( !members.every( ( { element } ) => resetTags.includes( element.localName ) ) ) {
			continue;
		}
		if ( members.some( ( { element } ) => element === root ) ) continue;
		const properties = fontProperties.filter( ( property ) =>
			declared.get( className )?.has( property )
			&& members.every( ( node ) => inheritsSame( node, property ) )
		);
		if ( properties.length > 0 ) removable.set( className, new Set( properties ) );
	}
	const removedCount = [ ...removable.values() ].reduce( ( sum, set ) => sum + set.size, 0 );
	if ( removedCount < minRemoved ) return { rules, resetCss: "" };

	return {
		rules: rules.map( ( rule ) => {
			const removed = removable.get( rule.className );
			if ( !isBaseRule( rule ) || !removed ) return rule;
			return {
				...rule,
				declarations: rule.declarations.filter( ( declaration ) =>
					!removed.has( propertyOf( declaration ) )
				)
			};
		} ),
		resetCss: resetCssOf(
			resetTags.filter( ( tag ) =>
				[ ...removable.keys() ].some( ( className ) =>
					elementsOf.get( className )?.some( ( { element } ) =>
						element.localName === tag
					)
				)
			)
		)
	};
};
