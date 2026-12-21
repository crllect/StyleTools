import { parentAcrossShadows } from "../../core/frames/shadowRoots";
import { pageAnimations } from "../../core/page/pageMotion";
import { shortNameOf } from "../../core/selectors/selector";
import type { MotionDetail, MotionRow, MotionRowKind } from "../../shared/motion/motion";
import { canScrub, easingOf, iterationDurationOf, keyframesCssOf, nameOf, readableNameOf, scrubPositionOf, scrubTo, targetNameOf, targetOf } from "./animationInfo";
import { safelySampleEasing } from "./easingPreview";
import type { GsapTween } from "./gsapRows";
import { gsapIterations, gsapProgress, gsapSpanSeconds, readGsapTweens, releaseGsapTween, seekGsapTween } from "./gsapRows";
import type { createJsTime } from "./jsTime";
import type { createPlayback } from "./playback";
import type { ScriptDriver } from "./scriptMotion";
import { createScriptMotionWatch, propertyNameOf, scriptSpanOf } from "./scriptMotion";
import { createScriptScrub } from "./scriptScrub";
import type { SvgDriver } from "./svgMotion";
import { svgDrivers, svgFactsOf, svgProgressOf, svgSeekMsOf } from "./svgMotion";

export type Moving =
	| { kind: "animation"; animation: Animation }
	| { kind: "media"; media: HTMLMediaElement }
	| { kind: "svg"; driver: SvgDriver }
	| { kind: "script"; driver: ScriptDriver }
	| { kind: "gsap"; tween: GsapTween };

type ScrubBase = {
	animations: Map<Animation, number>;
	media: Map<HTMLMediaElement, number>;
};

type MotionTargetOptions = {
	playback: ReturnType<typeof createPlayback>;
	jsTime: ReturnType<typeof createJsTime>;
	isOurs: ( element: Element ) => boolean;
	isFrozen: () => boolean;
	isGhost: ( animation: Animation ) => boolean;
};

export type MotionTarget = ReturnType<typeof createMotionTarget>;

export const maxMotionRows = 50;
const shortestScrubbableScriptMs = 250;
const listedMemberNames = 10;

const numeric = (
	time: CSSNumberish | null | undefined
) => ( typeof time === "number" ? time : 0 );

const clamp = ( value: number, low: number, high: number ) =>
	Math.min( Math.max( value, low ), high );

const animationKindOf = ( animation: Animation ): MotionRowKind => {
	if ( animation instanceof CSSAnimation ) return "CSS animation";
	if ( animation instanceof CSSTransition ) return "CSS transition";
	return "Web Animation";
};

const mediaDurationOf = ( media: HTMLMediaElement ) =>
	Number.isFinite( media.duration ) ? media.duration * 1000 : 0;

const seekMedia = ( media: HTMLMediaElement, milliseconds: number ) => {
	const duration = mediaDurationOf( media );
	if ( duration <= 0 ) return;
	const wrapped = media.loop
		? ( ( milliseconds % duration ) + duration ) % duration
		: milliseconds;
	media.currentTime = Math.min( Math.max( wrapped, 0 ), duration ) / 1000;
};

const groupName = ( elements: Element[], fallback: string ) => {
	const first = elements[0];
	if ( !first ) return fallback;
	return elements.length > 1
		? `${shortNameOf( first )} + ${elements.length - 1} more`
		: shortNameOf( first );
};

const memberNames = ( elements: Element[] ) =>
	elements.slice( 0, listedMemberNames ).map( shortNameOf ).join( ", " );

export const elementsOf = ( moving: Moving ): Element[] => {
	if ( moving.kind === "animation" ) {
		const target = targetOf( moving.animation );
		return target ? [ target ] : [];
	}
	if ( moving.kind === "media" ) return [ moving.media ];
	if ( moving.kind === "svg" ) return moving.driver.members;
	if ( moving.kind === "script" ) return [ ...moving.driver.elements.keys() ];
	return moving.tween.targets;
};

const isWithin = ( scope: Element, element: Element ) => {
	for (
		let current: Element | null = element;
		current;
		current = parentAcrossShadows( current )
	) {
		if ( current === scope ) return true;
	}
	return false;
};

const isInScope = ( moving: Moving, within: Element | null ) =>
	within === null
	|| elementsOf( moving ).some( ( element ) =>
		isWithin( within, element ) || ( moving.kind === "svg" && element.contains( within ) )
	);

export const createMotionTarget = (
	{ playback, jsTime, isOurs, isFrozen, isGhost }: MotionTargetOptions
) => {
	const scriptMotion = createScriptMotionWatch( isOurs );
	const scriptScrub = createScriptScrub( scriptMotion );
	const ids = new WeakMap<object, number>();
	const stableKeys = new Map<string, object>();
	const easingSamples = new Map<string, number[]>();
	const scriptScrubTimes = new Map<number, number>();
	const heldTweens = new Set<number>();
	let nextId = 1;
	let scrubBase: ScrubBase | null = null;
	let scrubOffset = 0;
	let scrubbing: { key: object; resume: () => void } | null = null;

	const idOf = ( moving: object ) => {
		const known = ids.get( moving );
		if ( known !== undefined ) return known;
		ids.set( moving, nextId );
		return nextId++;
	};

	const stableKey = ( name: string ) => {
		const known = stableKeys.get( name );
		if ( known ) return known;
		const key = {};
		stableKeys.set( name, key );
		return key;
	};

	const keyOf = ( moving: Moving ): object => {
		if ( moving.kind === "animation" ) return moving.animation;
		if ( moving.kind === "media" ) return moving.media;
		if ( moving.kind === "svg" ) return moving.driver.svg;
		if ( moving.kind === "script" ) return stableKey( `script:${moving.driver.id}` );
		return stableKey( `gsap:${moving.tween.id}` );
	};

	const movingIdOf = ( moving: Moving ) => idOf( keyOf( moving ) );

	const releaseScript = ( driverId: number ) => {
		scriptScrub.release( driverId );
		scriptScrubTimes.delete( driverId );
	};

	const releaseTween = ( tweenId: number ) => {
		releaseGsapTween( tweenId );
		heldTweens.delete( tweenId );
	};

	const releaseHeld = () => {
		scriptScrub.releaseAll();
		scriptScrubTimes.clear();
		[ ...heldTweens ].forEach( releaseTween );
	};

	const resetScrub = () => {
		scrubBase = null;
		scrubOffset = 0;
	};

	const animations = () =>
		pageAnimations().filter( ( animation ) => !isGhost( animation ) ).slice( 0, maxMotionRows );

	const media = () => playback.media();

	const step = ( milliseconds: number ) => {
		releaseHeld();
		resetScrub();
		playback.step( milliseconds );
		jsTime.step( milliseconds );
	};

	const scrubAll = ( offset: number ) => {
		releaseHeld();
		scrubBase ??= {
			animations: new Map(
				animations().map( ( animation ) => [ animation, numeric( animation.currentTime ) ] )
			),
			media: new Map( media().map( ( element ) => [ element, element.currentTime * 1000 ] ) )
		};
		for ( const [ animation, base ] of scrubBase.animations ) {
			animation.currentTime = base + offset;
		}
		for ( const [ element, base ] of scrubBase.media ) seekMedia( element, base + offset );
		playback.seekSvg( offset - scrubOffset );
		jsTime.step( offset - scrubOffset );
		scrubOffset = offset;
	};

	const gsapMovings = ( tweens: GsapTween[] ): Moving[] =>
		tweens.map( ( tween ) => ( { kind: "gsap", tween } ) );

	const scriptMovings = ( tweens: GsapTween[] ): Moving[] => {
		const animatedByGsap = new Set( tweens.flatMap( ( tween ) => tween.targets ) );
		return scriptMotion.moving( isFrozen() ).flatMap( ( driver ): Moving[] => {
			const elements = new Map(
				[ ...driver.elements ].filter( ( [ element ] ) => !animatedByGsap.has( element ) )
			);
			return elements.size > 0 ? [ { kind: "script", driver: { ...driver, elements } } ] : [];
		} );
	};

	const liveMovings = (): Moving[][] => [
		animations().map( ( animation ): Moving => ( { kind: "animation", animation } ) ),
		media().map( ( element ): Moving => ( { kind: "media", media: element } ) ),
		svgDrivers( playback.svgRoots().filter( ( svg ) => svg.isConnected ) ).map( (
			driver
		): Moving => ( { kind: "svg", driver } ) )
	];

	const allMovings = () => {
		const tweens = readGsapTweens();
		return [ ...liveMovings().flat(), ...scriptMovings( tweens ), ...gsapMovings( tweens ) ];
	};

	const movingById = ( id: number ): Moving | null => {
		const matches = ( moving: Moving ) => movingIdOf( moving ) === id;
		for ( const list of liveMovings() ) {
			const found = list.find( matches );
			if ( found ) return found;
		}
		const tweens = readGsapTweens();
		return gsapMovings( tweens ).find( matches )
			?? scriptMovings( tweens ).find( matches )
			?? null;
	};

	const holdOne = ( moving: Moving ): () => void => {
		if ( moving.kind === "script" ) {
			return () => {
				if ( !isFrozen() ) releaseScript( moving.driver.id );
			};
		}
		if ( moving.kind === "gsap" ) {
			return () => {
				if ( !isFrozen() ) releaseTween( moving.tween.id );
			};
		}
		if ( isFrozen() ) return () => {};
		if ( moving.kind === "animation" && moving.animation.playState !== "paused" ) {
			moving.animation.pause();
			return () => moving.animation.play();
		}
		if ( moving.kind === "media" && !moving.media.paused ) {
			moving.media.pause();
			return () => void moving.media.play().catch( () => {} );
		}
		if ( moving.kind === "svg" ) {
			const running = moving.driver.members.filter( ( svg ) => !svg.animationsPaused() );
			running.forEach( ( svg ) => svg.pauseAnimations() );
			return () => running.forEach( ( svg ) => svg.unpauseAnimations() );
		}
		return () => {};
	};

	const endScrub = () => {
		const current = scrubbing;
		scrubbing = null;
		current?.resume();
	};

	const scrubScript = ( driver: ScriptDriver, progress: number ) => {
		const { start, end } = scriptSpanOf( driver );
		const time = start + progress * ( end - start );
		scriptScrubTimes.set( driver.id, time );
		scriptScrub.override( driver, time, isFrozen() );
	};

	const scrubSvg = ( driver: SvgDriver, progress: number ) => {
		const seconds = svgSeekMsOf( svgFactsOf( driver.svg ), progress ) / 1000;
		driver.members.forEach( ( svg ) => svg.setCurrentTime( seconds ) );
	};

	const scrubMoving = ( moving: Moving, progress: number ) => {
		if ( moving.kind === "animation" ) scrubTo( moving.animation, progress );
		if ( moving.kind === "media" ) {
			seekMedia( moving.media, progress * mediaDurationOf( moving.media ) );
		}
		if ( moving.kind === "svg" ) scrubSvg( moving.driver, progress );
		if ( moving.kind === "script" ) scrubScript( moving.driver, progress );
		if ( moving.kind === "gsap" ) {
			heldTweens.add( moving.tween.id );
			seekGsapTween( moving.tween, progress );
		}
	};

	const scrub = ( id: number, progress: number ) => {
		const moving = movingById( id );
		if ( !moving ) return false;
		const key = keyOf( moving );
		if ( scrubbing?.key !== key ) {
			endScrub();
			scrubbing = { key, resume: holdOne( moving ) };
		}
		resetScrub();
		scrubMoving( moving, progress );
		return true;
	};

	const animationRow = ( animation: Animation ): MotionRow => {
		const timing = animation.effect?.getComputedTiming();
		return {
			id: idOf( animation ),
			frame: null,
			kind: animationKindOf( animation ),
			name: readableNameOf( animation ),
			rawName: nameOf( animation ),
			target: targetNameOf( animation ),
			delay: timing?.delay ?? 0,
			duration: iterationDurationOf( animation ),
			iterations: Number.isFinite( timing?.iterations ) ? timing?.iterations ?? 1 : null,
			currentTime: numeric( animation.currentTime ),
			progress: scrubPositionOf( animation ),
			canScrub: canScrub( animation ),
			members: 1
		};
	};

	const mediaRow = ( element: HTMLMediaElement ): MotionRow => {
		const duration = mediaDurationOf( element );
		const currentTime = element.currentTime * 1000;
		return {
			id: idOf( element ),
			frame: null,
			kind: element instanceof HTMLVideoElement ? "Video" : "Audio",
			name: shortNameOf( element ),
			rawName: shortNameOf( element ),
			target: shortNameOf( element ),
			delay: 0,
			duration,
			iterations: element.loop ? null : 1,
			currentTime,
			progress: duration > 0 ? Math.min( currentTime / duration, 1 ) : 0,
			canScrub: duration > 0,
			members: 1
		};
	};

	const svgRow = ( driver: SvgDriver ): MotionRow => {
		const { svg, members } = driver;
		const facts = svgFactsOf( svg );
		const currentTime = svg.getCurrentTime() * 1000;
		return {
			id: idOf( svg ),
			frame: null,
			kind: "SVG animation",
			name: facts.name,
			rawName: memberNames( members ),
			target: members.length > 1
				? `${shortNameOf( svg )} x ${members.length}`
				: shortNameOf( svg ),
			delay: facts.delay,
			duration: facts.duration,
			iterations: facts.iterations,
			currentTime,
			progress: svgProgressOf( facts, currentTime ),
			canScrub: facts.duration > 0,
			members: members.length
		};
	};

	const scriptRow = ( driver: ScriptDriver ): MotionRow => {
		const elements = [ ...driver.elements.keys() ];
		const { start, end } = scriptSpanOf( driver );
		const duration = end - start;
		const scrubTime = scriptScrubTimes.get( driver.id );
		const currentTime = scrubTime === undefined
			? duration
			: clamp( scrubTime - start, 0, duration );
		const properties = [
			...new Set(
				[ ...driver.elements.values() ].flatMap( ( tracks ) =>
					[ ...tracks.keys() ].map( propertyNameOf )
				)
			)
		];
		return {
			id: idOf( stableKey( `script:${driver.id}` ) ),
			frame: null,
			kind: "Script",
			name: groupName( elements, "Script" ),
			rawName: memberNames( elements ),
			target: properties.slice( 0, 3 ).join( ", " ) || "style",
			delay: 0,
			duration,
			iterations: 1,
			currentTime,
			progress: duration > 0 ? currentTime / duration : 0,
			canScrub: duration >= shortestScrubbableScriptMs,
			members: elements.length
		};
	};

	const gsapRow = ( tween: GsapTween ): MotionRow => {
		const duration = tween.duration * 1000;
		return {
			id: idOf( stableKey( `gsap:${tween.id}` ) ),
			frame: null,
			kind: "Script",
			name: groupName( tween.targets, "GSAP tween" ),
			rawName: memberNames( tween.targets ) || "GSAP tween",
			target: tween.properties.slice( 0, 3 ).join( ", " ) || "gsap",
			delay: tween.delay * 1000,
			duration,
			iterations: gsapIterations( tween ),
			currentTime: ( tween.delay + tween.totalTime ) * 1000,
			progress: gsapProgress( tween ),
			canScrub: gsapSpanSeconds( tween ) > 0,
			members: tween.targets.length
		};
	};

	const rowOf = ( moving: Moving ) => {
		if ( moving.kind === "animation" ) return animationRow( moving.animation );
		if ( moving.kind === "media" ) return mediaRow( moving.media );
		if ( moving.kind === "svg" ) return svgRow( moving.driver );
		if ( moving.kind === "script" ) return scriptRow( moving.driver );
		return gsapRow( moving.tween );
	};

	const samplesFor = ( easing: string ) => {
		const known = easingSamples.get( easing );
		if ( known ) return known;
		const samples = safelySampleEasing( easing );
		easingSamples.set( easing, samples );
		return samples;
	};

	const detailOf = ( moving: Moving | null ): MotionDetail | null => {
		if ( moving?.kind !== "animation" ) return null;
		const easing = easingOf( moving.animation );
		return {
			id: idOf( moving.animation ),
			name: nameOf( moving.animation ),
			easing,
			keyframes: keyframesCssOf( moving.animation ),
			easingSamples: samplesFor( easing )
		};
	};

	const rows = ( within: Element | null ) =>
		allMovings().filter( ( moving ) => isInScope( moving, within ) ).map( rowOf );

	const stop = () => {
		releaseHeld();
		scriptMotion.stop();
	};

	return {
		idOf,
		movingIdOf,
		movingById,
		step,
		scrubAll,
		scrub,
		endScrub,
		resetScrub,
		releaseHeld,
		rows,
		detailOf,
		scrubOffset: () => scrubOffset,
		stop
	};
};
