import { roundTo } from "../../core/elements/units";
import { shortNameOf } from "../../core/selectors/selector";

const ignoredKeyframeKeys = [ "offset", "computedOffset", "easing", "composite" ];

const toKebabCase = ( propertyName: string ) =>
	propertyName.startsWith( "--" ) ? propertyName : propertyName
		.replace( /^css(?=[A-Z])/, "" )
		.replace( /[A-Z]/g, ( letter ) => `-${letter.toLowerCase()}` )
		.replace( /^-/, "" );

const keyframeEffectOf = ( animation: Animation ) =>
	animation.effect instanceof KeyframeEffect ? animation.effect : null;

export const nameOf = ( animation: Animation ) => {
	if ( animation instanceof CSSAnimation ) return animation.animationName;
	if ( animation instanceof CSSTransition ) return `transition-${animation.transitionProperty}`;
	return animation.id || "script-animation";
};

const verbs: [ RegExp, string ][] = [
	[ /^opacity$/, "Fade" ],
	[ /^(rotate|transform-rotate)$/, "Spin" ],
	[ /^(translate|offset-distance|offset-path|left|top|right|bottom|inset)$/, "Slide" ],
	[ /^scale$/, "Scale" ],
	[ /^(width|height|max-height|max-width)$/, "Resize" ],
	[ /color$|^background|^fill$|^stroke$/, "Color" ],
	[ /^(filter|backdrop-filter)$/, "Filter" ],
	[ /shadow$/, "Shadow" ],
	[ /^clip-path$|^mask/, "Reveal" ],
	[ /^stroke-dash/, "Draw" ]
];

const animatedPropertiesOf = ( animation: Animation ) => {
	const keyframes = keyframeEffectOf( animation )?.getKeyframes() ?? [];
	const properties = new Set(
		keyframes.flatMap( ( keyframe ) =>
			Object.keys( keyframe ).filter( ( key ) => !ignoredKeyframeKeys.includes( key ) ).map(
				toKebabCase
			)
		)
	);
	if ( properties.has( "transform" ) ) {
		const values = keyframes.map( ( keyframe ) => String( keyframe.transform ?? "" ) ).join(
			" "
		);
		if ( /rotate/.test( values ) ) properties.add( "rotate" );
		if ( /translate|matrix/.test( values ) ) properties.add( "translate" );
		if ( /scale/.test( values ) ) properties.add( "scale" );
	}
	return [ ...properties ];
};

const describeMotion = ( animation: Animation ) => {
	const found = new Set<string>();
	for ( const property of animatedPropertiesOf( animation ) ) {
		const verb = verbs.find( ( [ pattern ] ) => pattern.test( property ) )?.[1];
		if ( verb ) found.add( verb );
	}
	return [ ...found ].slice( 0, 2 ).join( " + " ) || "Animate";
};

const looksGenerated = ( name: string ) =>
	/\d/.test( name )
	&& /[a-z]/i.test( name )
	&& /[a-z\d]{5,}$/i.test( name )
	&& !/^[a-z]+(-[a-z]+)*(-\d+)?$/i.test( name );

const genericNames = [ "kf", "anim", "animate", "animation", "keyframe", "keyframes" ];

const moduleNameOf = ( name: string ) => {
	const found = /^[A-Za-z][\w-]*?_(\w+?)__[\w-]+$/.exec( name )?.[1]
		?? /^(?:animate-|keyframes?-|kf-|anim-)?([a-z][a-z-]*[a-z])[-_](?=[a-z]*\d)[\da-z]{5,}$/i
			.exec(
				name
			)
			?.[1]
		?? null;
	return found && found.length > 2 && !genericNames.includes( found.toLowerCase() )
		? found
		: null;
};

export const readableNameOf = ( animation: Animation ) => {
	if ( animation instanceof CSSTransition ) return `Transition - ${animation.transitionProperty}`;
	const raw = animation instanceof CSSAnimation ? animation.animationName : animation.id;
	if ( !raw ) return describeMotion( animation );
	const fromModule = moduleNameOf( raw );
	if ( fromModule && !looksGenerated( fromModule ) ) return fromModule;
	return looksGenerated( raw ) ? describeMotion( animation ) : raw;
};

export const kindOf = ( animation: Animation ) => {
	if ( animation instanceof CSSAnimation ) return "animation";
	if ( animation instanceof CSSTransition ) return "transition";
	return "script";
};

export const targetNameOf = ( animation: Animation ) => {
	const target = keyframeEffectOf( animation )?.target;
	return target ? shortNameOf( target ) : "no target";
};

export const iterationDurationOf = ( animation: Animation ) => {
	const duration = animation.effect?.getComputedTiming().duration;
	return typeof duration === "number" ? duration : 0;
};

const numericTime = (
	time: CSSNumberish | null | undefined
) => ( typeof time === "number" ? time : 0 );

const scrubWindowOf = ( animation: Animation ) => {
	const timing = animation.effect?.getComputedTiming();
	const endTime = numericTime( timing?.endTime );
	const iterationDuration = iterationDurationOf( animation );
	const delay = timing?.delay ?? 0;
	const repeatsForever = !Number.isFinite( endTime );
	const elapsed = numericTime( animation.currentTime ) - delay;
	const iterationStart = iterationDuration > 0
		? Math.max( Math.floor( elapsed / iterationDuration ), 0 ) * iterationDuration
		: 0;
	return repeatsForever
		? { start: delay + iterationStart, length: iterationDuration }
		: { start: delay, length: numericTime( timing?.activeDuration ) };
};

export const canScrub = ( animation: Animation ) =>
	animation.timeline instanceof DocumentTimeline && scrubWindowOf( animation ).length > 0;

export const scrubPositionOf = ( animation: Animation ) => {
	const { start, length } = scrubWindowOf( animation );
	if ( length <= 0 ) return 0;
	return Math.min( Math.max( ( numericTime( animation.currentTime ) - start ) / length, 0 ), 1 );
};

export const scrubTo = ( animation: Animation, position: number ) => {
	const { start, length } = scrubWindowOf( animation );
	animation.currentTime = start + position * length;
};

export const easingOf = ( animation: Animation ) => {
	const effect = keyframeEffectOf( animation );
	const effectEasing = effect?.getTiming().easing ?? "linear";
	return effectEasing === "linear" ? effect?.getKeyframes()[0]?.easing ?? "linear" : effectEasing;
};

const declarationsOf = ( keyframe: ComputedKeyframe, keepsEasing: boolean ) =>
	[
		...Object
			.entries( keyframe )
			.filter( ( [ key ] ) => !ignoredKeyframeKeys.includes( key ) )
			.map( ( [ key, value ] ) => `${toKebabCase( key )}: ${value};` ),
		...( keepsEasing && keyframe.easing && keyframe.easing !== "linear"
			? [ `animation-timing-function: ${keyframe.easing};` ]
			: [] )
	]
		.join( " " );

export const keyframesCssOf = ( animation: Animation, name = nameOf( animation ) ) => {
	const keyframes = keyframeEffectOf( animation )?.getKeyframes() ?? [];
	const keepsEasing = !( animation instanceof CSSAnimation );
	const steps = keyframes.map( ( keyframe ) =>
		`\t${roundTo( keyframe.computedOffset * 100, 2 )}% { ${
			declarationsOf( keyframe, keepsEasing )
		} }`
	);
	return `@keyframes ${name} {\n${steps.join( "\n" )}\n}`;
};

export const targetOf = ( animation: Animation ) => keyframeEffectOf( animation )?.target ?? null;

export const animationValueOf = ( animation: Animation, name = nameOf( animation ) ) => {
	const timing = keyframeEffectOf( animation )?.getTiming();
	if ( !timing ) return "";
	const iterations = timing.iterations === Infinity
		? "infinite"
		: String( timing.iterations ?? 1 );
	const fill = !timing.fill || timing.fill === "auto" ? "none" : timing.fill;
	return [
		name,
		`${iterationDurationOf( animation )}ms`,
		timing.easing ?? "linear",
		`${timing.delay ?? 0}ms`,
		iterations,
		timing.direction ?? "normal",
		fill
	]
		.join( " " );
};
