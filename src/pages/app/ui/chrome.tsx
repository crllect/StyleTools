import { For, Show, createEffect, createSignal, createUniqueId, on, onCleanup, onMount } from "solid-js";
import type { FrameShape, TreeNode, WindowShape } from "./shapes";
import { branchPaths, chromeStops, fadingStops, framePaths, glowStops, hoveredLineColor, lineColor, riseShoulder, secondaryFadingStops, titleWidthOf, windowPaths } from "./shapes";

type Stops = readonly (readonly [ number, string ])[];

const Gradient = (
	props: {
		id: string;
		from: readonly [ number, number ];
		to: readonly [ number, number ];
		stops: Stops;
	}
) => (
	<linearGradient
		id={ props.id }
		gradientUnits="userSpaceOnUse"
		x1={ props.from[0] }
		y1={ props.from[1] }
		x2={ props.to[0] }
		y2={ props.to[1] }
	>
		<For each={ props.stops }>
			{ ( [ offset, color ] ) => <stop offset={ offset } stop-color={ color } /> }
		</For>
	</linearGradient>
);

const textChanges: MutationObserverInit = { subtree: true, childList: true, characterData: true };

const observeLayout = (
	target: Element,
	measure: () => void,
	watched: (readonly [ Element, MutationObserverInit ])[] = []
) => {
	const resize = new ResizeObserver( measure );
	const mutation = new MutationObserver( measure );
	resize.observe( target );
	watched.forEach( ( [ element, changes ] ) => {
		resize.observe( element );
		mutation.observe( element, changes );
	} );
	window.addEventListener( "resize", measure );
	void document.fonts.ready.then( measure );
	onCleanup( () => {
		resize.disconnect();
		mutation.disconnect();
		window.removeEventListener( "resize", measure );
	} );
};

const titleSelector =
	":scope > .settingsTitle, :scope > .groupTitle, :scope > .groupHeader > :first-child";

export const WindowOutline = ( props: { strong?: boolean; selected?: boolean } ) => {
	const id = createUniqueId();
	const [ shape, setShape ] = createSignal<WindowShape | null>( null );
	let svg: SVGSVGElement | undefined;
	onMount( () => {
		const section = svg?.parentElement;
		if ( !section ) return;
		const title = section.querySelector( titleSelector );
		const measure = () =>
			setShape( {
				width: section.offsetWidth,
				height: section.offsetHeight,
				tab: titleWidthOf( title )
			} );
		observeLayout( section, measure, title ? [ [ title, textChanges ] ] : [] );
	} );
	const highlightOpacity = () => props.strong ? 1 : 0.6;
	return (
		<svg
			ref={ svg }
			class="windowOutline"
			aria-hidden="true"
			width={ shape()?.width ?? 0 }
			height={ shape()?.height ?? 0 }
		>
			<Show when={ shape() }>
				{ ( current ) => {
					const paths = () => windowPaths( current() );
					return (
						<>
							<defs>
								<Gradient
									id={ `${id}-tab` }
									from={ [ 0, 0 ] }
									to={ [ 0, paths().tabHeight ] }
									stops={ [
										[
											0,
											props.strong
												? "rgb(159 180 255 / 0.12)"
												: "rgb(200 210 255 / 0.06)"
										],
										[ 1, "rgb(159 180 255 / 0)" ]
									] }
								/>
								<Gradient
									id={ `${id}-left` }
									from={ [ 0, paths().radius ] }
									to={ [ 0, paths().leftEnd ] }
									stops={ fadingStops }
								/>
								<Gradient
									id={ `${id}-top` }
									from={ [ 0, 0 ] }
									to={ [ paths().topEnd, paths().topLine ] }
									stops={ fadingStops }
								/>
								<Show when={ props.selected }>
									<Gradient
										id={ `${id}-right` }
										from={ [ 0, current().height - paths().radius ] }
										to={ [ 0, paths().rightEnd ] }
										stops={ secondaryFadingStops }
									/>
									<Gradient
										id={ `${id}-bottom` }
										from={ [ current().width, current().height ] }
										to={ [ paths().bottomEnd, paths().bottomLine ] }
										stops={ secondaryFadingStops }
									/>
								</Show>
							</defs>
							<Show when={ paths().tabFill }>
								{ ( fill ) => <path d={ fill() } fill={ `url(#${id}-tab)` } /> }
							</Show>
							<path d={ paths().outline } fill="none" stroke={ lineColor } />
							<path
								class="chromeStroke"
								d={ paths().leftHighlight }
								fill="none"
								stroke={ `url(#${id}-left)` }
								opacity={ highlightOpacity() }
							/>
							<path
								class="chromeStroke"
								d={ paths().topHighlight }
								fill="none"
								stroke={ `url(#${id}-top)` }
								opacity={ highlightOpacity() }
							/>
							<Show when={ props.selected }>
								<path
									class="chromeStroke"
									d={ paths().rightHighlight }
									fill="none"
									stroke={ `url(#${id}-right)` }
									opacity={ highlightOpacity() }
								/>
								<path
									class="chromeStroke"
									d={ paths().bottomHighlight }
									fill="none"
									stroke={ `url(#${id}-bottom)` }
									opacity={ highlightOpacity() }
								/>
							</Show>
						</>
					);
				} }
			</Show>
		</svg>
	);
};

const frameShapeOf = ( shell: Element ): FrameShape | null => {
	const rail = shell.querySelector( ".rail" );
	const top = shell.querySelector( ".appTop" );
	const tab = shell.querySelector( ".viewTab[aria-selected=\"true\"]" );
	const strip = shell.querySelector<HTMLElement>( ".viewTabList" );
	if ( !top ) return null;
	const width = document.documentElement.clientWidth;
	const corner = pixelsOf( "--rail-corner" );
	const app = shell.querySelector( ".app" );
	const edge = rail ? rail.getBoundingClientRect().right : app?.getBoundingClientRect().left;
	if ( edge === undefined ) return null;
	const railEdge = edge + 0.5;
	const tabBox = tab?.getBoundingClientRect();
	const stripBox = strip?.getBoundingClientRect();
	const fades = strip?.dataset.fade ?? "";
	const fade = pixelsOf( "--strip-fade" );
	const clearLeft = ( stripBox?.left ?? 0 ) + ( fades.includes( "back" ) ? fade : 0 );
	const clearRight = ( stripBox?.right ?? 0 ) - ( fades.includes( "forward" ) ? fade : 0 );
	const shown = tabBox
		? Math.max( 0, Math.min( tabBox.right, clearRight ) - Math.max( tabBox.left, clearLeft ) )
		: 0;
	const left = Math.max( ( tabBox?.left ?? 0 ) + tabInset, railEdge + corner + riseShoulder );
	const right = Math.min( ( tabBox?.right ?? 0 ) - tabInset, width - riseShoulder );
	return {
		width,
		height: window.innerHeight,
		railEdge,
		base: top.getBoundingClientRect().bottom - 0.5,
		tabLeft: left,
		tabRight: Math.max( left, right ),
		lift: tabBox && tabBox.width > 0 ? Math.min( 1, shown / tabBox.width ) : 0,
		corner
	};
};

const tabInset = 12;

const tabChanges: MutationObserverInit = {
	...textChanges,
	attributes: true,
	attributeFilter: [ "aria-selected" ]
};

const pixelsOf = ( token: string ) =>
	parseFloat( getComputedStyle( document.documentElement ).getPropertyValue( token ) ) || 0;

const motionMs = pixelsOf;

const prefersStill = () => matchMedia( "(prefers-reduced-motion: reduce)" ).matches;

const easeOut = ( progress: number ) => 1 - ( 1 - progress ) ** 3;

const blend = ( from: number, to: number, progress: number ) => from + ( to - from ) * progress;

const onlyTabMoved = ( from: FrameShape, to: FrameShape ) =>
	from.width === to.width
	&& from.height === to.height
	&& from.railEdge === to.railEdge
	&& from.base === to.base
	&& from.corner === to.corner;

const sameFrame = ( from: FrameShape | null, to: FrameShape | null ) =>
	from !== null
	&& to !== null
	&& onlyTabMoved( from, to )
	&& from.tabLeft === to.tabLeft
	&& from.tabRight === to.tabRight
	&& from.lift === to.lift;

const settleShare = 3;

const createFrameGlide = ( show: ( shape: FrameShape | null ) => void ) => {
	let shown: FrameShape | null = null;
	let target: FrameShape | null = null;
	let frame = 0;
	let isFollowing = false;
	const display = ( shape: FrameShape | null ) => {
		shown = shape;
		show( shape );
	};
	onCleanup( () => cancelAnimationFrame( frame ) );

	const glide = ( from: FrameShape, next: FrameShape, duration: number ) => {
		let start: number | null = null;
		const step = ( now: number ) => {
			start ??= now;
			const progress = easeOut( Math.min( 1, ( now - start ) / duration ) );
			display( {
				...next,
				tabLeft: blend( from.tabLeft, next.tabLeft, progress ),
				tabRight: blend( from.tabRight, next.tabRight, progress ),
				lift: blend( from.lift, next.lift, progress )
			} );
			if ( progress < 1 ) frame = requestAnimationFrame( step );
		};
		frame = requestAnimationFrame( step );
	};

	const follow = ( timeConstant: number ) => {
		if ( isFollowing ) return;
		isFollowing = true;
		let last: number | null = null;
		const step = ( now: number ) => {
			const current = shown;
			const goal = target;
			if ( !current || !goal ) {
				isFollowing = false;
				return;
			}
			const elapsed = last === null ? 0 : now - last;
			last = now;
			const lift = current.lift
				+ ( goal.lift - current.lift ) * ( 1 - Math.exp( -elapsed / timeConstant ) );
			const settled = Math.abs( goal.lift - lift ) < 0.002;
			display( { ...goal, lift: settled ? goal.lift : lift } );
			isFollowing = !settled;
			if ( !settled ) frame = requestAnimationFrame( step );
		};
		frame = requestAnimationFrame( step );
	};

	return ( next: FrameShape | null, follows = false ) => {
		if ( sameFrame( target, next ) ) return;
		target = next;
		const from = shown;
		const duration = motionMs( follows ? "--motion-fast" : "--motion-base" );
		const canMove = from !== null && next !== null && onlyTabMoved( from, next );
		if ( !canMove || prefersStill() || !duration ) {
			cancelAnimationFrame( frame );
			isFollowing = false;
			display( next );
			return;
		}
		if ( follows ) {
			display( { ...next, lift: from.lift } );
			follow( duration / settleShare );
			return;
		}
		cancelAnimationFrame( frame );
		isFollowing = false;
		if ( from.lift > 0 && next.lift > 0 ) glide( from, next, duration );
		else display( next );
	};
};

export const TabFrame = () => {
	const id = createUniqueId();
	const [ shape, setShape ] = createSignal<FrameShape | null>( null );
	const glideTo = createFrameGlide( setShape );
	let svg: SVGSVGElement | undefined;
	onMount( () => {
		const shell = svg?.parentElement;
		if ( !shell ) return;
		const measure = () => glideTo( frameShapeOf( shell ) );
		const follow = ( event: Event ) => {
			if ( event.target instanceof Element && event.target.matches( ".viewTabList" ) ) {
				glideTo( frameShapeOf( shell ), true );
			}
		};
		const top = shell.querySelector( ".appTop" );
		observeLayout( shell, measure, top ? [ [ top, tabChanges ] ] : [] );
		shell.addEventListener( "scroll", follow, true );
		onCleanup( () => shell.removeEventListener( "scroll", follow, true ) );
	} );
	const paths = () => {
		const current = shape();
		return current ? framePaths( current ) : null;
	};
	return (
		<svg ref={ svg } class="chromeFrame" aria-hidden="true">
			<Show when={ paths() }>
				{ ( current ) => (
					<>
						<defs>
							<Gradient
								id={ `${id}-glow` }
								from={ [ current().glowFrom, 0 ] }
								to={ [ current().glowTo, 0 ] }
								stops={ glowStops }
							/>
							<Gradient
								id={ `${id}-down` }
								from={ [ 0, current().fadeTop ] }
								to={ [ 0, current().fadeBottom ] }
								stops={ [ [ 0, "white" ], [ 1, "black" ] ] }
							/>
							<mask id={ `${id}-rail` } maskUnits="userSpaceOnUse">
								<rect width="100%" height="100%" fill="white" />
								<rect
									y={ current().fadeTop }
									width={ current().railEdge + 1 }
									height="100%"
									fill={ `url(#${id}-down)` }
								/>
							</mask>
						</defs>
						<path d={ current().outline } fill="none" stroke={ lineColor } />
						<path
							class="chromeStroke"
							d={ current().glow ?? "" }
							opacity={ current().glowOpacity }
							fill="none"
							stroke={ `url(#${id}-glow)` }
							mask={ current().fadesDownRail ? `url(#${id}-rail)` : undefined }
						/>
					</>
				) }
			</Show>
		</svg>
	);
};

const treeNodesOf = ( tree: HTMLElement ): TreeNode[] =>
	[ ...tree.querySelectorAll<HTMLElement>( ".treeItem" ) ].map( ( item ) => ( {
		x: item.offsetLeft + parseFloat( getComputedStyle( item ).paddingLeft ),
		y: item.offsetTop + item.offsetHeight / 2,
		depth: Number( item.dataset.depth ?? 0 ),
		selected: item.dataset.branch === "chrome"
	} ) );

export const TreeBranches = ( props: { hovered?: number | null; revision?: unknown } ) => {
	const id = createUniqueId();
	const [ nodes, setNodes ] = createSignal<TreeNode[]>( [] );
	let svg: SVGSVGElement | undefined;
	let measure = () => {};
	onMount( () => {
		const tree = svg?.parentElement;
		if ( !tree ) return;
		measure = () => setNodes( treeNodesOf( tree ) );
		observeLayout( tree, measure, [ [ tree, { childList: true } ] ] );
	} );
	createEffect( on( () => props.revision, () => measure(), { defer: true } ) );
	return (
		<svg ref={ svg } class="treeBranches" aria-hidden="true">
			<For each={ branchPaths( nodes() ) }>
				{ ( branch, index ) => (
					<Show
						when={ branch.selected }
						fallback={ 
							<path
								d={ branch.d }
								fill="none"
								stroke={ branch.index === props.hovered
									? hoveredLineColor
									: lineColor }
							/>
						 }
					>
						<defs>
							<Gradient
								id={ `${id}-${index()}` }
								from={ branch.from }
								to={ branch.to }
								stops={ chromeStops }
							/>
						</defs>
						<path
							class="chromeStroke"
							d={ branch.d }
							fill="none"
							stroke={ `url(#${id}-${index()})` }
							stroke-width={ 1.4 }
						/>
					</Show>
				) }
			</For>
		</svg>
	);
};
