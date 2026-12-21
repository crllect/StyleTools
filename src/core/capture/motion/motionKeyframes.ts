import type { StyleRule } from "../../../shared/capture/components";
import { blockCss } from "../../styles/cssText";
import { readableValue } from "../css/tidy";
import { isFlatWithin } from "../markup/flatTree";
import { fitEasing } from "./easingFit";
import type { Lifetime, MotionRecording, MotionSample } from "./motionRecording";
import { numbersIn } from "./motionRecording";

const maxEasingError = 0.03;
const channelTolerance = 0.03;
const longDecimal = /-?\d+\.\d{4,}/g;

type Stop = MotionSample & { easing: string };
type Parsed = { shape: string; numbers: number[] };

const parsedOf = ( value: string ): Parsed => ( {
	shape: value.replace( numbersIn, "#" ),
	numbers: ( value.match( numbersIn ) ?? [] ).map( Number )
} );

const linearStops = ( move: MotionSample[] ): Stop[] =>
	move.map( ( sample ) => ( { ...sample, easing: "linear" } ) );

const movesOf = ( samples: MotionSample[] ) => {
	const moves: MotionSample[][] = [];
	let current: MotionSample[] = [];
	samples.forEach( ( sample, index ) => {
		if ( index > 0 && sample.value === samples[index - 1]?.value ) {
			moves.push( current );
			current = [];
		}
		current.push( sample );
	} );
	moves.push( current );
	return moves.filter( ( move ) => move.length > 0 );
};

const farthestIndexOf = ( parsed: Parsed[] ) => {
	const start = parsed[0]?.numbers ?? [];
	const distances = parsed.map( ( { numbers } ) =>
		numbers.reduce(
			( sum, number, index ) => sum + Math.abs( number - ( start[index] ?? 0 ) ),
			0
		)
	);
	return distances.indexOf( Math.max( ...distances ) );
};

const progressOf = ( parsed: Parsed[] ) => {
	const first = parsed[0]?.numbers ?? [];
	const last = parsed.at( -1 )?.numbers ?? [];
	const deltas = first.map( ( number, index ) => ( last[index] ?? 0 ) - number );
	const lead = deltas.reduce(
		( best, delta, index ) => Math.abs( delta ) > Math.abs( deltas[best] ?? 0 ) ? index : best,
		0
	);
	const leadDelta = deltas[lead] ?? 0;
	if ( Math.abs( leadDelta ) < 1e-9 ) return null;
	const progress = parsed.map( ( { numbers } ) =>
		( ( numbers[lead] ?? 0 ) - ( first[lead] ?? 0 ) ) / leadDelta
	);
	const isConsistent = first.every( ( start, channel ) => {
		const values = parsed.map( ( { numbers } ) => numbers[channel] ?? 0 );
		const range = Math.max( ...values ) - Math.min( ...values );
		const tolerance = Math.max( Math.abs( deltas[channel] ?? 0 ), range ) * channelTolerance
			+ 1e-3;
		return values.every( ( value, index ) =>
			Math.abs( value - ( start + ( progress[index] ?? 0 ) * ( deltas[channel] ?? 0 ) ) )
				<= tolerance
		);
	} );
	return isConsistent ? progress : null;
};

const shapeRunsOf = ( move: MotionSample[], parsed: Parsed[] ) => {
	const runs: MotionSample[][] = [];
	move.forEach( ( sample, index ) => {
		const isSameShape = index > 0 && parsed[index]?.shape === parsed[index - 1]?.shape;
		if ( isSameShape ) runs.at( -1 )?.push( sample );
		else runs.push( [ sample ] );
	} );
	return runs;
};

const fitMove = ( move: MotionSample[] ): Stop[] => {
	if ( move.length <= 2 ) return linearStops( move );
	const parsed = move.map( ( { value } ) => parsedOf( value ) );
	if ( parsed.some( ( { shape } ) => shape !== parsed[0]?.shape ) ) {
		return shapeRunsOf( move, parsed ).flatMap( fitMove );
	}
	const startTime = move[0]?.time ?? 0;
	const span = ( move.at( -1 )?.time ?? 0 ) - startTime;
	const progress = progressOf( parsed );
	let cut = farthestIndexOf( parsed );
	if ( progress && span > 0 ) {
		const fit = fitEasing(
			move.map( ( { time }, index ) => ( {
				at: ( time - startTime ) / span,
				progress: progress[index] ?? 0
			} ) )
		);
		if ( fit.error <= maxEasingError ) {
			return [
				{ ...move[0] as MotionSample, easing: fit.easing },
				{ ...move.at( -1 ) as MotionSample, easing: "linear" }
			];
		}
		cut = fit.worst;
	}
	if ( cut <= 0 || cut >= move.length - 1 ) cut = Math.floor( move.length / 2 );
	return [
		...fitMove( move.slice( 0, cut + 1 ) ).slice( 0, -1 ),
		...fitMove( move.slice( cut ) )
	];
};

const stopsOf = ( samples: MotionSample[] ) => movesOf( samples ).flatMap( fitMove );

const roundedValue = ( value: string ) =>
	value.replace( longDecimal, ( number ) => String( Number( Number( number ).toFixed( 3 ) ) ) );

const percentOf = ( time: number, duration: number ) =>
	`${Number( ( ( time / duration ) * 100 ).toFixed( 3 ) )}%`;

const identityMatrix = "matrix(1, 0, 0, 1, 0, 0)";

const comparable = ( property: string, value: string ) =>
	property === "transform" && value === "none" ? identityMatrix : value;

const shownValue = ( value: string ) => {
	const rounded = roundedValue( value );
	return rounded === identityMatrix ? "none" : rounded;
};

const keyframesBodyOf = ( property: string, samples: MotionSample[], duration: number ) =>
	stopsOf(
		samples.map( ( sample ) => ( { ...sample, value: comparable( property, sample.value ) } ) )
	)
		.map( ( { time, value, easing } ) =>
			blockCss( percentOf( time, duration ), [
				readableValue( `${property}: ${shownValue( value )};` ),
				...( easing === "linear" ? [] : [ `animation-timing-function: ${easing};` ] )
			] )
		);

type DisplayStop = { time: number; display: string };

export const lifetimeStopsOf = ( { spans, display }: Lifetime, duration: number ) => {
	const stops: DisplayStop[] = [ { time: 0, display: "none" } ];
	const show = ( time: number, shown: string ) => {
		const clamped = Math.min( Math.max( time, 0 ), duration );
		const last = stops.at( -1 );
		if ( last && last.time >= clamped ) last.display = shown;
		else stops.push( { time: clamped, display: shown } );
	};
	for ( const { bornAt, diedAt } of spans ) {
		show( bornAt, display );
		if ( diedAt !== null ) show( diedAt, "none" );
	}
	const final = stops.at( -1 )?.display ?? "none";
	if ( ( stops.at( -1 )?.time ?? 0 ) < duration ) {
		stops.push( { time: duration, display: final } );
	}
	return stops;
};

const lifetimeKeyframesOf = ( lifetime: Lifetime, duration: number ) =>
	lifetimeStopsOf( lifetime, duration ).map( ( { time, display } ) =>
		blockCss( percentOf( time, duration ), [
			`display: ${display};`,
			"animation-timing-function: step-end;"
		] )
	);

const sizeProperties = new Set( [ "width", "height" ] );
const sameFrameMs = 1;

export type Containment = ( ancestor: Element, element: Element ) => boolean;

export const changeTimesOf = ( samples: MotionSample[] ) =>
	samples.flatMap( ( sample, index ) =>
		index > 0 && sample.value !== samples[index - 1]?.value ? [ sample.time ] : []
	);

export const lifetimeChangeTimesOf = ( { spans }: Lifetime ) =>
	spans.flatMap( ( { bornAt, diedAt } ) => diedAt === null ? [ bornAt ] : [ bornAt, diedAt ] );

export const followsDisplayChanges = (
	samples: MotionSample[],
	displayTimes: number[],
	duration: number
) => {
	const changes = changeTimesOf( samples );
	return displayTimes.length > 0
		&& changes.length > 0
		&& changes.every( ( time ) =>
			time >= duration
			|| displayTimes.some( ( shownAt ) => Math.abs( shownAt - time ) <= sameFrameMs )
		);
};

const displayChangesOf = ( recording: MotionRecording ) => {
	const byElement = new Map<Element, number[]>();
	const add = ( element: Element, times: number[] ) => {
		if ( times.length > 0 ) {
			byElement.set( element, [ ...byElement.get( element ) ?? [], ...times ] );
		}
	};
	for ( const [ element, tracks ] of recording.tracks ) {
		add( element, changeTimesOf( tracks.get( "display" ) ?? [] ) );
	}
	for ( const [ element, lifetime ] of recording.lifetimes ) {
		add( element, lifetimeChangeTimesOf( lifetime ) );
	}
	return byElement;
};

export const flatContainmentOf =
	( recording: MotionRecording ): Containment => ( ancestor, element ) => {
		if ( ancestor !== element && isFlatWithin( ancestor, element ) ) return true;
		const ghost = recording.ghosts.find( ( { element: buried } ) =>
			buried === element || buried.contains( element )
		);
		return ghost !== undefined && isFlatWithin( ancestor, ghost.parent );
	};

const scriptedSize = ( element: Element, property: string ) => {
	const style = ( element as Partial<HTMLElement> ).style;
	if ( !style ) return false;
	const limit = property === "height" ? "maxHeight" : "maxWidth";
	return ( style.getPropertyValue?.( property ) ?? "" ) !== ""
		|| ( style[limit] ?? "" ) !== "";
};

export const sizeTracksFollowingChildren = (
	recording: MotionRecording,
	isInside: Containment
) => {
	const displayChanges = displayChangesOf( recording );
	const followed = new Map<Element, Set<string>>();
	for ( const [ element, tracks ] of recording.tracks ) {
		const sizeTracks = [ ...tracks ].filter( ( [ property ] ) =>
			sizeProperties.has( property )
		);
		if ( sizeTracks.length === 0 ) continue;
		const displayTimes = [ ...displayChanges ].flatMap( ( [ changed, times ] ) =>
			changed !== element && isInside( element, changed ) ? times : []
		);
		const properties = sizeTracks
			.filter( ( [ property, samples ] ) =>
				!scriptedSize( element, property )
				&& followsDisplayChanges( samples, displayTimes, recording.duration )
			)
			.map( ( [ property ] ) => property );
		if ( properties.length > 0 ) followed.set( element, new Set( properties ) );
	}
	return followed;
};

const secondsOf = ( milliseconds: number ) => `${Number( ( milliseconds / 1000 ).toFixed( 2 ) )}s`;

export type MotionStyles = {
	classOf: Map<Element, string>;
	rules: StyleRule[];
	keyframesCss: string;
	keyframesByName: ReadonlyMap<string, string>;
};

export type DrivenProperties = ReadonlyMap<Element, ReadonlySet<string>>;

export const motionStylesOf = (
	recording: MotionRecording,
	captured: Set<Element>,
	rootClass: string,
	driven: DrivenProperties = new Map(),
	isInside: Containment = flatContainmentOf( recording )
): MotionStyles => {
	const followingChildren = sizeTracksFollowingChildren( recording, isInside );
	const nameByBody = new Map<string, string>();
	const countByProperty = new Map<string, number>();
	const keyframes = new Map<string, string>();
	const classByAnimation = new Map<string, string>();
	const classOf = new Map<Element, string>();
	const rules: StyleRule[] = [];
	const timing = `${secondsOf( recording.duration )} linear ${
		recording.loops ? "infinite" : "both"
	}`;
	const nameOf = ( property: string, body: string[] ) => {
		const key = `${property}\n${body.join( "\n" )}`;
		const known = nameByBody.get( key );
		if ( known ) return known;
		const count = ( countByProperty.get( property ) ?? 0 ) + 1;
		countByProperty.set( property, count );
		const name = `${rootClass}-${property}-${count}`;
		nameByBody.set( key, name );
		keyframes.set( name, blockCss( `@keyframes ${name}`, body ) );
		return name;
	};
	const animated = new Set( [ ...recording.tracks.keys(), ...recording.lifetimes.keys() ] );
	for ( const element of animated ) {
		if ( !captured.has( element ) ) continue;
		const lifetime = recording.lifetimes.get( element );
		const skipped = driven.get( element );
		const followsChildren = followingChildren.get( element );
		const bodies = [ ...recording.tracks.get( element ) ?? [] ]
			.filter( ( [ property ] ) =>
				!skipped?.has( property )
				&& !followsChildren?.has( property )
				&& !( lifetime && property === "display" )
			)
			.map( ( [ property, samples ] ) =>
				[ property, keyframesBodyOf( property, samples, recording.duration ) ] as const
			);
		if ( lifetime ) {
			bodies.push( [ "display", lifetimeKeyframesOf( lifetime, recording.duration ) ] );
		}
		if ( bodies.length === 0 ) continue;
		const animation = bodies
			.map( ( [ property, body ] ) => `${nameOf( property, body )} ${timing}` )
			.join( ", " );
		const known = classByAnimation.get( animation );
		if ( known ) {
			classOf.set( element, known );
			continue;
		}
		const className = `${rootClass}__motion-${classByAnimation.size + 1}`;
		classByAnimation.set( animation, className );
		classOf.set( element, className );
		rules.push( {
			state: "default",
			className,
			pseudoElement: "",
			declarations: [ `animation: ${animation};` ]
		} );
	}
	return {
		classOf,
		rules,
		keyframesCss: [ ...keyframes.values() ].join( "\n\n" ),
		keyframesByName: keyframes
	};
};
