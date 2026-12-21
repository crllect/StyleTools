import { findAcross, pageAnimations } from "../../core/page/pageMotion";
import { animatedSvgRoots } from "./svgMotion";

type MediaState = { originalRate: number; pausedByUs: boolean };

const slowestMediaRate = 0.0625;
const fastestMediaRate = 16;
const mediaSelector = "video, audio";

export const createPlayback = () => {
	const originalRates = new WeakMap<Animation, number>();
	const appliedRates = new WeakMap<Animation, number>();
	const mediaStates = new WeakMap<HTMLMediaElement, MediaState>();
	const replayOwned = new Set<HTMLMediaElement>();
	let rate = 1;
	let pendingFrame: number | null = null;

	const isOnDocumentTimeline = ( animation: Animation ) =>
		animation.timeline instanceof DocumentTimeline;

	const scaleAnimation = ( animation: Animation ) => {
		if ( !originalRates.has( animation ) ) {
			originalRates.set(
				animation,
				animation.playbackRate
			);
		}
		const scaledRate = ( originalRates.get( animation ) ?? 1 ) * rate;
		if ( ( appliedRates.get( animation ) ?? originalRates.get( animation ) ) === scaledRate ) {
			return;
		}
		appliedRates.set( animation, scaledRate );
		if ( scaledRate === 0 ) animation.playbackRate = 0;
		else animation.updatePlaybackRate( scaledRate );
	};

	const scaleMedia = ( media: HTMLMediaElement ) => {
		if ( replayOwned.has( media ) ) return;
		const state = mediaStates.get( media )
			?? { originalRate: media.playbackRate, pausedByUs: false };
		mediaStates.set( media, state );
		if ( rate === 0 ) {
			if ( !media.paused ) {
				media.pause();
				state.pausedByUs = true;
			}
			return;
		}
		if ( state.pausedByUs ) {
			state.pausedByUs = false;
			void media.play().catch( () => {} );
		}
		const scaledRate = Math.min(
			Math.max( state.originalRate * rate, slowestMediaRate ),
			fastestMediaRate
		);
		if ( media.playbackRate !== scaledRate ) media.playbackRate = scaledRate;
	};

	const listsRefreshMs = 1000;
	const heldSvgRoots = new Set<SVGSVGElement>();
	let media: HTMLMediaElement[] = [];
	let svgRoots: SVGSVGElement[] = [];
	let listsReadAt = -Infinity;
	let lastFrameAt = performance.now();

	const readLists = () => {
		const now = performance.now();
		if ( now - listsReadAt < listsRefreshMs ) return;
		listsReadAt = now;
		media = findAcross<HTMLMediaElement>( mediaSelector );
		svgRoots = animatedSvgRoots();
	};

	const svgRootsNow = () => {
		readLists();
		return svgRoots;
	};

	const mediaElements = () => {
		readLists();
		return media.filter( ( element ) => element.isConnected );
	};

	const forgetLists = () => {
		listsReadAt = -Infinity;
	};

	const driveSvgAnimations = ( elapsed: number ) => {
		for ( const svg of svgRootsNow() ) {
			if ( rate === 1 ) {
				if ( heldSvgRoots.delete( svg ) ) svg.unpauseAnimations();
				continue;
			}
			if ( !heldSvgRoots.has( svg ) ) {
				svg.pauseAnimations();
				heldSvgRoots.add( svg );
			}
			if ( rate > 0 ) svg.setCurrentTime( svg.getCurrentTime() + ( elapsed / 1000 ) * rate );
		}
	};

	const applyRate = ( elapsed: number ) => {
		pageAnimations().filter( isOnDocumentTimeline ).forEach( scaleAnimation );
		mediaElements().forEach( scaleMedia );
		driveSvgAnimations( elapsed );
	};

	const keepApplying = () => {
		const now = performance.now();
		applyRate( now - lastFrameAt );
		lastFrameAt = now;
		pendingFrame = rate === 1 ? null : requestAnimationFrame( keepApplying );
	};

	const setRate = ( nextRate: number ) => {
		rate = nextRate;
		if ( pendingFrame !== null ) cancelAnimationFrame( pendingFrame );
		lastFrameAt = performance.now();
		keepApplying();
	};

	const seekSvg = ( milliseconds: number ) => {
		for ( const svg of svgRootsNow() ) {
			svg.setCurrentTime( Math.max( svg.getCurrentTime() + milliseconds / 1000, 0 ) );
		}
	};

	const step = ( milliseconds: number ) => {
		for ( const animation of pageAnimations() ) {
			if ( typeof animation.currentTime === "number" ) animation.currentTime += milliseconds;
		}
		for ( const media of mediaElements() ) media.currentTime += milliseconds / 1000;
		seekSvg( milliseconds );
	};

	const setReplayOwned = ( media: HTMLMediaElement, owned: boolean ) => {
		if ( owned ) replayOwned.add( media );
		else replayOwned.delete( media );
	};

	return {
		setReplayOwned,
		setRate,
		step,
		seekSvg,
		svgRoots: svgRootsNow,
		media: mediaElements,
		forgetLists,
		getRate: () => rate,
		countMedia: () => mediaElements().length
	};
};
