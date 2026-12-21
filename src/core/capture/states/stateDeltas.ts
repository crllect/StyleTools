import type { ComponentState, StyleRule } from "../../../shared/capture/components";
import { stateLayers } from "../../../shared/capture/components";
import { isNoise } from "../../../tools/rip/computed";
import type { Sandbox } from "../../../tools/rip/sandbox";
import { declarationsOf } from "../../styles/cssText";
import { flatParentOf } from "../markup/flatTree";

export type RawStyle = Map<string, string>;

export type PseudoRead = { raw: RawStyle; appears: string[] | null };

export type StateLook = { main: RawStyle; pseudo: PseudoRead[] };

export type StateRead = StateLook & { isInsideHidden: boolean };

export type ForcedRead = { state: ComponentState; styles: StateRead[] };

export type StateNode = {
	element: Element;
	className: string;
	tokenize: ( declaration: string ) => string;
	layoutInStates: ReadonlyMap<string, ReadonlySet<string>>;
};

export const pseudoElements = [ "::before", "::after" ];

export const layoutContext =
	/^(margin|position|inset|top|right|bottom|left|z-index|float|clear|flex|flex-grow|flex-shrink|flex-basis|align-self|justify-self|place-self|order|grid-area|grid-row|grid-column|grid-row-start|grid-row-end|grid-column-start|grid-column-end)$|^margin-/;

export const sizeProperty =
	/^(width|height|min-width|min-height|max-width|max-height|inline-size|block-size)$/;

const unwatchedProperty =
	/^(--|transition|-webkit-|transform-origin$|perspective-origin$)|(^|-)(block|inline)(-|$)/;

export const isStepProperty = ( property: string ) => !unwatchedProperty.test( property );

const transitionProperty = /^transition/;
const intrinsicSize = /^(auto|min-content|max-content|fit-content)$/;
const variableReference = /\bvar\(/;

const followsTextColor = [
	"border-top-color",
	"border-right-color",
	"border-bottom-color",
	"border-left-color",
	"outline-color",
	"text-decoration-color",
	"text-emphasis-color",
	"column-rule-color",
	"row-rule-color",
	"caret-color",
	"-webkit-text-fill-color",
	"-webkit-text-stroke-color"
];

const kebabCase = ( name: string ) =>
	name.startsWith( "--" )
		? name
		: name.replace( /[A-Z]/g, ( letter ) => `-${letter.toLowerCase()}` );

const animatedPropertiesOf = ( element: Element, pseudoElement?: string ) =>
	new Set(
		element
			.getAnimations( { subtree: true } )
			.flatMap( ( animation ) => {
				const effect = animation.effect;
				if ( animation instanceof CSSTransition || !( effect instanceof KeyframeEffect ) ) {
					return [];
				}
				if ( effect.target !== element ) return [];
				if ( ( effect.pseudoElement ?? undefined ) !== pseudoElement ) return [];
				return effect.getKeyframes().flatMap( ( keyframe ) => Object.keys( keyframe ) );
			} )
			.map( kebabCase )
	);

export const rawStyleOf = ( element: Element, pseudoElement?: string ): RawStyle => {
	const style = getComputedStyle( element, pseudoElement );
	const animated = animatedPropertiesOf( element, pseudoElement );
	return new Map(
		[ ...style ]
			.filter( ( property ) => !animated.has( property ) )
			.map( ( property ) => [ property, style.getPropertyValue( property ) ] )
	);
};

export const hasContent = ( style: RawStyle ) =>
	![ "none", "normal" ].includes( style.get( "content" ) ?? "none" );

export const followsParent = (
	before: string | undefined,
	parentBefore: string | undefined,
	after: string | undefined,
	parentAfter: string | undefined
) => before !== undefined && before === parentBefore && after === parentAfter;

export const layoutAllowance =
	( layoutInStates: ReadonlyMap<string, unknown>, isRoot: boolean ) => ( property: string ) => {
		const isSize = sizeProperty.test( property );
		if ( !isSize && !layoutContext.test( property ) ) return true;
		if ( isRoot && !isSize ) return false;
		return layoutInStates.has( property );
	};

export const authoredStateSize = ( values: ReadonlySet<string> | undefined ) => {
	if ( !values || values.size !== 1 ) return null;
	const [ value = "" ] = values;
	if ( variableReference.test( value ) ) return null;
	return value.includes( "%" ) || intrinsicSize.test( value ) ? value : null;
};

export const deltaOf = (
	before: RawStyle,
	after: RawStyle,
	element: Element,
	allows: ( property: string ) => boolean
) => {
	const changed = new Map<string, string>();
	const style = getComputedStyle( element );
	for ( const [ property, value ] of after ) {
		const previous = before.get( property );
		if ( value === previous || isNoise( property, style ) ) continue;
		if ( transitionProperty.test( property ) || !allows( property ) ) continue;
		const followsColor = followsTextColor.includes( property )
			&& value === after.get( "color" )
			&& previous === before.get( "color" );
		if ( !followsColor ) changed.set( property, value );
	}
	return changed;
};

const alwaysAllowed = () => true;

export type StateDeltaOptions = {
	root: Element;
	nodes: StateNode[];
	defaultStyles: RawStyle[];
	defaultPseudoStyles: RawStyle[][];
	forcedStyles: ForcedRead[];
	disabledLooks: ReadonlyMap<Element, StateLook>;
	hiddenByDefault: ReadonlySet<Element>;
	sandbox: Sandbox;
	readable: ( declaration: string ) => string;
};

type NodeDeltas = { byState: StyleRule[][]; disabled: StyleRule[] };

type RuleTarget = Pick<StyleRule, "state" | "selfState">;

type BaseLook = { main: RawStyle; pseudo: RawStyle[]; isDefault: boolean };

const disabledTarget: RuleTarget = { state: "default", selfState: ":disabled" };

export const createStateDeltas = (
	{
		root,
		nodes,
		defaultStyles,
		defaultPseudoStyles,
		forcedStyles,
		disabledLooks,
		hiddenByDefault,
		sandbox,
		readable
	}: StateDeltaOptions
) => {
	const indexOfElement = new Map( nodes.map( ( { element }, index ) => [ element, index ] ) );
	const parentIndexOf = ( { element }: StateNode ) => {
		const parent = flatParentOf( element );
		return parent ? indexOfElement.get( parent ) : undefined;
	};

	const defaultBases = nodes.map( ( _node, index ): BaseLook | null => {
		const main = defaultStyles[index];
		const pseudo = defaultPseudoStyles[index];
		return main && pseudo ? { main, pseudo, isDefault: true } : null;
	} );

	const layerOf = ( state: ComponentState ) => {
		const base = stateLayers[state];
		return base ? forcedStyles.find( ( read ) => read.state === base ) ?? null : null;
	};

	const baseLooksOf = ( state: ComponentState ) => {
		const layer = layerOf( state );
		return nodes.map( ( _node, index ): BaseLook | null => {
			const read = layer?.styles[index];
			if ( !read || read.isInsideHidden ) return defaultBases[index] ?? null;
			return {
				main: read.main,
				pseudo: read.pseudo.map( ( { raw } ) => raw ),
				isDefault: false
			};
		} );
	};

	const toDeclarations = ( changed: Map<string, string>, node: StateNode ) =>
		declarationsOf( sandbox.compress( changed ), document.baseURI )
			.map( readable )
			.map( node.tokenize );

	const inherits = ( element: Element, property: string, value: string ) =>
		sandbox.isInherited( property, value ) && sandbox.inheritsValue( element, property, value );

	const withAuthoredSizes = ( delta: Map<string, string>, node: StateNode ) => {
		for ( const property of delta.keys() ) {
			if ( !sizeProperty.test( property ) ) continue;
			const authored = authoredStateSize( node.layoutInStates.get( property ) );
			if ( authored ) delta.set( property, authored );
		}
		return delta;
	};

	const withRevealedDisplay = (
		delta: Map<string, string>,
		node: StateNode,
		after: RawStyle
	) => {
		const display = after.get( "display" );
		if ( !hiddenByDefault.has( node.element ) || !display || display === "none" ) return delta;
		delta.delete( "display" );
		return new Map( [ [ "display", display ], ...delta ] );
	};

	const mainDelta = (
		node: StateNode,
		index: number,
		styles: StateRead[],
		bases: (BaseLook | null)[]
	) => {
		const base = bases[index];
		const before = base?.main;
		const after = styles[index]?.main;
		if ( !before || !after ) return new Map<string, string>();
		const delta = deltaOf(
			before,
			after,
			node.element,
			layoutAllowance( node.layoutInStates, node.element === root )
		);
		const parentIndex = parentIndexOf( node );
		const parentBases = base?.isDefault ? defaultBases : bases;
		const parentBefore = parentIndex === undefined ? undefined : parentBases[parentIndex]?.main;
		const parentAfter = parentIndex === undefined ? undefined : styles[parentIndex]?.main;
		for ( const [ property, value ] of delta ) {
			if (
				parentBefore
				&& parentAfter
				&& followsParent(
					before.get( property ),
					parentBefore.get( property ),
					value,
					parentAfter.get( property )
				)
				&& inherits( node.element, property, value )
			) {
				delta.delete( property );
			}
		}
		const sized = withAuthoredSizes( delta, node );
		return base?.isDefault ? withRevealedDisplay( sized, node, after ) : sized;
	};

	const pseudoStateRules = (
		target: RuleTarget,
		node: StateNode,
		base: BaseLook | null,
		read: StateLook
	): StyleRule[] =>
		pseudoElements.flatMap( ( pseudoElement, pseudoIndex ): StyleRule[] => {
			const before = base?.pseudo[pseudoIndex];
			const current = read.pseudo[pseudoIndex]?.raw;
			const mainBefore = base?.main;
			if ( !before || !current || !mainBefore ) return [];
			const rule = ( declarations: string[] ): StyleRule[] =>
				declarations.length > 0
					? [ { ...target, className: node.className, pseudoElement, declarations } ]
					: [];
			if ( !hasContent( current ) ) {
				return hasContent( before ) ? rule( [ "content: none;" ] ) : [];
			}
			if ( !hasContent( before ) ) return [];
			const change = deltaOf( before, current, node.element, alwaysAllowed );
			for ( const [ property, value ] of change ) {
				if (
					followsParent(
						before.get( property ),
						mainBefore.get( property ),
						value,
						read.main.get( property )
					)
					&& sandbox.isInherited( property, value )
				) {
					change.delete( property );
				}
			}
			return rule( change.size > 0 ? toDeclarations( change, node ) : [] );
		} );

	const appearingRules = (
		target: RuleTarget,
		node: StateNode,
		base: BaseLook | null,
		read: StateLook
	): StyleRule[] =>
		pseudoElements.flatMap( ( pseudoElement, pseudoIndex ): StyleRule[] => {
			const shown = read.pseudo[pseudoIndex];
			const wasShown = base?.pseudo[pseudoIndex];
			if ( !shown?.appears || !wasShown || hasContent( wasShown ) ) return [];
			return [ {
				...target,
				className: node.className,
				pseudoElement,
				declarations: [
					`content: ${shown.raw.get( "content" ) ?? "\"\""};`,
					...shown
						.appears
						.filter( ( declaration ) => !declaration.startsWith( "content:" ) )
						.map( readable )
						.map( node.tokenize )
				]
			} ];
		} );

	const basesByState = new Map(
		forcedStyles.map( ( { state } ) => [ state, baseLooksOf( state ) ] as const )
	);

	const stateRulesOf = ( node: StateNode, index: number ) =>
		forcedStyles.map( ( { state, styles } ): StyleRule[] => {
			const read = styles[index];
			if ( !read || read.isInsideHidden ) return [];
			const bases = basesByState.get( state ) ?? [];
			const base = bases[index] ?? null;
			const delta = mainDelta( node, index, styles, bases );
			return [
				...( delta.size === 0 ? [] : [ {
					state,
					className: node.className,
					pseudoElement: "",
					declarations: toDeclarations( delta, node )
				} ] ),
				...pseudoStateRules( { state }, node, base, read ),
				...appearingRules( { state }, node, base, read )
			];
		} );

	const disabledRulesOf = ( node: StateNode, index: number ): StyleRule[] => {
		const look = disabledLooks.get( node.element );
		const before = defaultStyles[index];
		if ( !look || !before ) return [];
		const delta = withAuthoredSizes(
			deltaOf(
				before,
				look.main,
				node.element,
				layoutAllowance( node.layoutInStates, node.element === root )
			),
			node
		);
		return [
			...( delta.size === 0 ? [] : [ {
				...disabledTarget,
				className: node.className,
				pseudoElement: "",
				declarations: toDeclarations( delta, node )
			} ] ),
			...pseudoStateRules( disabledTarget, node, defaultBases[index] ?? null, look ),
			...appearingRules( disabledTarget, node, defaultBases[index] ?? null, look )
		];
	};

	const deltasByNode: NodeDeltas[] = nodes.map( ( node, index ) => ( {
		byState: stateRulesOf( node, index ),
		disabled: disabledRulesOf( node, index )
	} ) );

	const behaviorKeys = deltasByNode.map( ( { byState, disabled } ) =>
		JSON.stringify(
			[ ...byState.flat(), ...disabled ].map( (
				{ state, pseudoElement, selfState = "", declarations }
			) => [ state, pseudoElement, selfState, declarations ] )
		)
	);

	const firstOfEachClass = (
		nodeList: StateNode[],
		rulesOf: ( deltas: NodeDeltas ) => StyleRule[]
	) => {
		const seen = new Set<string>();
		return nodeList.flatMap( ( node, index ) => {
			const deltas = deltasByNode[index];
			if ( !deltas || seen.has( node.className ) ) return [];
			seen.add( node.className );
			return rulesOf( deltas ).map( ( rule ) => ( { ...rule, className: node.className } ) );
		} );
	};

	return {
		behaviorKeys,
		stateRulesFor: ( nodeList: StateNode[] ) =>
			forcedStyles.flatMap( ( _read, stateIndex ) =>
				firstOfEachClass( nodeList, ( { byState } ) => byState[stateIndex] ?? [] )
			),
		disabledRulesFor: ( nodeList: StateNode[] ) =>
			firstOfEachClass( nodeList, ( { disabled } ) => disabled )
	};
};
