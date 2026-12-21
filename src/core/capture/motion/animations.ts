import type { CaptureAnimation } from "../../../shared/capture/captureAnimations";
import { animationValueOf, easingOf, iterationDurationOf, keyframesCssOf, readableNameOf } from "../../../tools/motion/animationInfo";
import { safelySampleEasing } from "../../../tools/motion/easingPreview";
import { keyframesByName } from "../../../tools/rip/atRules";
import { animationsWithin } from "../../frames/shadowRoots";
import { splitAtTopLevel } from "../../styles/cssText";
import type { WalkedRule } from "../../styles/styleSheets";
import { replaceVariables, variableNamesIn } from "../../styles/variableCalls";
import type { Authored } from "../css/authored";
import { isTrackedProperty } from "../css/authored";
import type { RawStyle } from "../states/stateDeltas";
import type { MotionStyles } from "./motionKeyframes";

const ignoredKeyframeKeys = [ "offset", "computedOffset", "easing", "composite" ];

const propertyOf = ( declaration: string ) =>
	declaration.slice( 0, declaration.indexOf( ":" ) ).trim();

const kebabCase = ( name: string ) =>
	name.startsWith( "--" )
		? name
		: name.replace( /^css(?=[A-Z])/, "" ).replace( /[A-Z]/g, ( letter ) =>
			`-${letter.toLowerCase()}` );

const slug = ( text: string ) =>
	text.toLowerCase().replace( /[^a-z\d]+/g, "-" ).replace( /^-|-$/g, "" ) || "animation";

export const listOf = ( value: string | undefined ) =>
	splitAtTopLevel( value ?? "", ( character ) => character === "," )
		.parts
		.map( ( part ) => part.trim() )
		.filter( Boolean );

export const variablesUsedIn = ( css: string ) => [ ...new Set( variableNamesIn( css ) ) ];

export const customPropertiesAnimatedIn = ( css: string ) => [
	...new Set(
		[ ...css.matchAll( /(?:^|[{;\s])(--[\w-]+)\s*:/g ) ].flatMap( ( [ , name ] ) =>
			name ? [ name ] : []
		)
	)
];

export const millisecondsOf = ( time: string ) => {
	const value = parseFloat( time );
	if ( Number.isNaN( value ) ) return 0;
	return time.trim().endsWith( "ms" ) ? value : value * 1000;
};

const isRunning = ( animation: Animation ) =>
	!( animation instanceof CSSTransition )
	&& animation.playState !== "idle"
	&& animation.effect instanceof KeyframeEffect;

export const drivenPropertiesOf = ( element: Element, pseudoElement = "" ) =>
	new Set(
		element.getAnimations( { subtree: true } ).flatMap( ( animation ) => {
			const effect = animation.effect;
			if ( !isRunning( animation ) || !( effect instanceof KeyframeEffect ) ) return [];
			if ( effect.target !== element || ( effect.pseudoElement ?? "" ) !== pseudoElement ) {
				return [];
			}
			return effect
				.getKeyframes()
				.flatMap( ( keyframe ) =>
					Object.keys( keyframe ).filter( ( key ) =>
						!ignoredKeyframeKeys.includes( key )
					)
				)
				.map( kebabCase );
		} )
	);

const resolvedVariables = ( value: string, style: CSSStyleDeclaration ): string =>
	replaceVariables(
		value,
		( { name, fallback } ) =>
			( style.getPropertyValue( name ) ?? "" ).trim()
			|| ( fallback === null ? "" : resolvedVariables( fallback, style ) )
	);

export const withAnimationBase = (
	declarations: string[],
	element: Element,
	pseudoElement: string,
	authored: Authored
) => {
	const driven = [ ...drivenPropertiesOf( element, pseudoElement ) ].filter( isTrackedProperty );
	if ( driven.length === 0 ) return declarations;
	const declared = authored.declared( element, pseudoElement );
	const style = getComputedStyle( element, pseudoElement || undefined );
	const baseOf = ( property: string ) => {
		const value = declared.get( property );
		return value === undefined ? null : resolvedVariables( value, style );
	};
	const keepsComputed = ( declaration: string ) => {
		const property = propertyOf( declaration );
		return !driven.includes( property )
			|| ( !authored.isComplete && baseOf( property ) === null );
	};
	return [
		...declarations.filter( keepsComputed ),
		...driven.flatMap( ( property ) => {
			const value = baseOf( property );
			return value === null || value === "" ? [] : [ `${property}: ${value};` ];
		} )
	];
};

export type AnimationTarget = { element: Element; pseudoElement: string; style: RawStyle };

export type KeyframeUser = { element: Element; pseudoElement: string; names: string[] };

export const animationNamesOf = ( style: RawStyle ) =>
	listOf( style.get( "animation-name" ) ).filter( ( name ) => name !== "none" );

export const keyframeUsersOf = ( targets: AnimationTarget[] ): KeyframeUser[] =>
	targets.map( ( { element, pseudoElement, style } ) => ( {
		element,
		pseudoElement,
		names: animationNamesOf( style )
	} ) );

export const variableHoldersOf = (
	keyframes: ReadonlyMap<string, string>,
	users: KeyframeUser[]
) => {
	const holdersOf = new Map<string, KeyframeUser[]>();
	for ( const user of users ) {
		for ( const name of user.names ) {
			for ( const variable of variablesUsedIn( keyframes.get( name ) ?? "" ) ) {
				const holders = holdersOf.get( variable ) ?? [];
				if ( !holders.includes( user ) ) holders.push( user );
				holdersOf.set( variable, holders );
			}
		}
	}
	return holdersOf;
};

export type HeldValue = { element: Element; value: string };

export const splitVariableValues = ( valuesOf: ReadonlyMap<string, HeldValue[]> ) => {
	const rootVariables: string[] = [];
	const elementVariables = new Map<Element, string[]>();
	for ( const [ variable, values ] of valuesOf ) {
		const distinct = [ ...new Set( values.map( ( { value } ) => value ) ) ];
		if ( distinct.length === 1 ) {
			rootVariables.push( `${variable}: ${distinct[0]};` );
			continue;
		}
		for ( const { element, value } of values ) {
			const own = elementVariables.get( element ) ?? [];
			if ( !own.some( ( declaration ) => declaration.startsWith( `${variable}:` ) ) ) {
				own.push( `${variable}: ${value}` );
			}
			elementVariables.set( element, own );
		}
	}
	return { rootVariables, elementVariables };
};

export const keyframeVariablesOf = (
	keyframes: ReadonlyMap<string, string>,
	users: KeyframeUser[]
) => splitVariableValues(
	new Map(
		[ ...variableHoldersOf( keyframes, users ) ].map( ( [ variable, holders ] ) => [
			variable,
			holders.flatMap( ( { element, pseudoElement } ) => {
				const value = (
					getComputedStyle( element, pseudoElement || undefined )
						.getPropertyValue( variable ) ?? ""
				)
					.trim();
				return value ? [ { element, value } ] : [];
			} )
		] )
	)
);

export const animatedCustomPropertiesOf = (
	keyframes: Iterable<string>,
	transitionProperties: Iterable<string>
) => new Set( [
	...[ ...keyframes ].flatMap( customPropertiesAnimatedIn ),
	...[ ...transitionProperties ].flatMap( ( value ) =>
		listOf( value ).filter( ( name ) => name.startsWith( "--" ) )
	)
] );

const ownAndGeneratedStylesOf = ( elements: Element[] ) =>
	elements.flatMap( ( element ) =>
		[ undefined, "::before", "::after" ].map( ( pseudoElement ) =>
			getComputedStyle( element, pseudoElement )
		)
	);

export const registeredNamesIn = ( rules: WalkedRule[] ) =>
	new Set(
		rules.flatMap( ( { rule } ) => rule instanceof CSSPropertyRule ? [ rule.name ] : [] )
	);

export const registeredAnimatedProperties = ( elements: Element[], rules: WalkedRule[] ) => {
	const registered = registeredNamesIn( rules );
	if ( registered.size === 0 ) return registered;
	const styles = ownAndGeneratedStylesOf( elements );
	const names = new Set(
		styles.flatMap( ( style ) => listOf( style.animationName ) ).filter( ( name ) =>
			name !== "none"
		)
	);
	const animated = animatedCustomPropertiesOf(
		keyframesByName( names, rules ).values(),
		styles.map( ( style ) => style.transitionProperty )
	);
	return new Set( [ ...animated ].filter( ( name ) => registered.has( name ) ) );
};

const isSameOrLonghand = ( property: string, declared: string ) =>
	declared === property || declared.startsWith( `${property}-` );

export const withRegisteredVariables = (
	declarations: string[],
	element: Element,
	pseudoElement: string,
	templates: ReadonlyMap<string, readonly string[]>,
	registered: ReadonlySet<string>
) => {
	if ( registered.size === 0 ) return declarations;
	const style = getComputedStyle( element, pseudoElement || undefined );
	const usesRegistered = ( value: string ) =>
		variableNamesIn( value ).some( ( name ) => registered.has( name ) );
	let result = declarations;
	for ( const [ property, values ] of templates ) {
		const template = values.findLast( usesRegistered );
		if ( !template ) continue;
		const current = variableNamesIn( template )
			.filter( ( name ) => registered.has( name ) )
			.map( ( name ) => ( style.getPropertyValue( name ) ?? "" ).trim() )
			.filter( Boolean );
		const holdsCurrent = ( declaration: string ) =>
			current.some( ( value ) => declaration.includes( value ) );
		const isReplaced = ( declaration: string ) =>
			isSameOrLonghand( property, propertyOf( declaration ) ) && holdsCurrent( declaration );
		const isCovering = ( declaration: string ) =>
			property.startsWith( `${propertyOf( declaration )}-` ) && holdsCurrent( declaration );
		if (
			!result.some( ( declaration ) =>
				isReplaced( declaration ) || isCovering( declaration )
			)
		) {
			continue;
		}
		const written = replaceVariables(
			template,
			( { name, fallback } ) =>
				registered.has( name )
					? `var(${name}${fallback === null ? "" : `, ${fallback}`})`
					: ( style.getPropertyValue( name ) ?? "" ).trim() || fallback || ""
		);
		result = [
			...result.filter( ( declaration ) => !isReplaced( declaration ) ),
			`${property}: ${written};`
		];
	}
	return result;
};

export type ScriptAnimation = { animation: Animation; element: Element; name: string };

const uniqueName = ( name: string, used: Set<string> ) => {
	let candidate = name;
	for ( let count = 2; used.has( candidate ); count++ ) candidate = `${name}-${count}`;
	used.add( candidate );
	return candidate;
};

export const scriptAnimationsOf = (
	root: Element,
	elements: ReadonlySet<Element>,
	rootClass: string
): ScriptAnimation[] => {
	const used = new Set<string>();
	return animationsWithin( root ).flatMap( ( animation ) => {
		const effect = animation.effect;
		if ( animation instanceof CSSAnimation || !isRunning( animation ) ) return [];
		if ( !( effect instanceof KeyframeEffect ) || effect.pseudoElement ) return [];
		const element = effect.target;
		if ( !element || !elements.has( element ) || effect.getKeyframes().length === 0 ) return [];
		if ( getComputedStyle( element ).animationName !== "none" ) return [];
		const name = uniqueName( `${rootClass}-${slug( readableNameOf( animation ) )}`, used );
		return [ { animation, element, name } ];
	} );
};

export const scriptDeclarationsOf = ( scripted: ScriptAnimation[] ) => {
	const valuesOf = new Map<Element, string[]>();
	for ( const { animation, element, name } of scripted ) {
		valuesOf.set( element, [
			...valuesOf.get( element ) ?? [],
			animationValueOf( animation, name )
		] );
	}
	return new Map(
		[ ...valuesOf ].map( ( [ element, values ] ) =>
			[ element, `animation: ${values.join( ", " )};` ] as const
		)
	);
};

export const scriptKeyframesOf = ( scripted: ScriptAnimation[] ) =>
	scripted.map( ( { animation, name } ) => keyframesCssOf( animation, name ) );

export type AnimationSource = Omit<CaptureAnimation, "className"> & {
	element: Element | null;
	className: string | null;
};

const iterationsOf = ( value: string | number | undefined ) => {
	if ( value === undefined ) return 1;
	if ( value === "infinite" || value === Infinity ) return null;
	const count = Number( value );
	return Number.isFinite( count ) ? count : 1;
};

const at = ( list: string[], index: number ) =>
	list.length === 0 ? undefined : list[index % list.length];

const sampled = ( source: Omit<AnimationSource, "easingSamples"> ): AnimationSource => ( {
	...source,
	easingSamples: safelySampleEasing( source.easing )
} );

export const cssAnimationSourcesOf = (
	root: Element,
	targets: AnimationTarget[],
	keyframes: ReadonlyMap<string, string>
) => {
	const live = animationsWithin( root ).filter( ( animation ): animation is CSSAnimation =>
		animation instanceof CSSAnimation
	);
	const seen = new Set<string>();
	return targets.flatMap( ( { element, style } ) => {
		const names = listOf( style.get( "animation-name" ) );
		const durations = listOf( style.get( "animation-duration" ) );
		const delays = listOf( style.get( "animation-delay" ) );
		const counts = listOf( style.get( "animation-iteration-count" ) );
		const easings = listOf( style.get( "animation-timing-function" ) );
		return names.flatMap( ( name, index ) => {
			const css = keyframes.get( name );
			if ( name === "none" || !css || seen.has( name ) ) return [];
			seen.add( name );
			const running = live.find( ( animation ) => animation.animationName === name );
			return [ sampled( {
				element,
				className: null,
				name: running ? readableNameOf( running ) : name,
				duration: millisecondsOf( at( durations, index ) ?? "0s" ),
				delay: millisecondsOf( at( delays, index ) ?? "0s" ),
				iterations: iterationsOf( at( counts, index ) ),
				easing: at( easings, index ) ?? "ease",
				keyframes: css
			} ) ];
		} );
	} );
};

export const scriptAnimationSourcesOf = ( scripted: ScriptAnimation[] ) =>
	scripted.map( ( { animation, element, name } ) => {
		const timing = animation.effect?.getTiming();
		return sampled( {
			element,
			className: null,
			name: readableNameOf( animation ),
			duration: iterationDurationOf( animation ),
			delay: timing?.delay ?? 0,
			iterations: iterationsOf( timing?.iterations ),
			easing: easingOf( animation ),
			keyframes: keyframesCssOf( animation, name )
		} );
	} );

export const recordedAnimationSourcesOf = (
	motion: MotionStyles,
	{ duration, loops }: { duration: number; loops: boolean }
) => motion.rules.flatMap( ( rule ) =>
	rule.declarations.flatMap( ( declaration ) =>
		listOf( declaration.slice( declaration.indexOf( ":" ) + 1 ).replace( /;$/, "" ) )
			.flatMap( ( animation ) => {
				const [ name = "" ] = animation.split( /\s+/ );
				const css = motion.keyframesByName.get( name );
				return css
					? [ sampled( {
						element: null,
						className: rule.className,
						name,
						duration,
						delay: 0,
						iterations: loops ? null : 1,
						easing: "linear",
						keyframes: css
					} ) ]
					: [];
			} )
	)
);

export const captureAnimationsOf = (
	sources: AnimationSource[],
	classOf: ( element: Element ) => string | undefined
): CaptureAnimation[] =>
	sources.flatMap( ( { element, className, ...animation } ) => {
		const resolved = className ?? ( element ? classOf( element ) : undefined );
		return resolved ? [ { ...animation, className: resolved } ] : [];
	} );
