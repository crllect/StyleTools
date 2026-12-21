import { For, Show, createEffect, createMemo, createSignal, on, onCleanup, onMount } from "solid-js";
import type { TabOverflow } from "../../../shared/preferences";
import { Icon } from "./icon";
import { createMenu } from "./menu";

const moreButtonWidth = 32;
const scrollShare = 0.7;
const scrollGlideMs = 180;
const lineHeight = 16;

const easeOut = ( progress: number ) => 1 - ( 1 - progress ) ** 3;

const prefersStill = () => matchMedia( "(prefers-reduced-motion: reduce)" ).matches;

const sum = ( values: number[] ) => values.reduce( ( total, value ) => total + value, 0 );

export const fittingTabs = ( widths: number[], available: number, current: number ) => {
	const all = widths.map( ( _, index ) => index );
	if ( sum( widths ) <= available ) return all;
	const room = available - moreButtonWidth;
	let used = widths[current] ?? 0;
	const shown = new Set( [ current ] );
	for ( const index of all ) {
		if ( index === current ) continue;
		const width = widths[index] ?? 0;
		if ( used + width > room ) break;
		shown.add( index );
		used += width;
	}
	return all.filter( ( index ) => shown.has( index ) );
};

type ViewTabsProps<View extends string> = {
	views: readonly View[];
	current: View;
	overflow: TabOverflow;
	onPick: ( view: View ) => void;
};

export const ViewTabs = <View extends string>( props: ViewTabsProps<View> ) => {
	const [ widths, setWidths ] = createSignal<number[]>( [] );
	const [ available, setAvailable ] = createSignal( Infinity );
	const [ canScroll, setCanScroll ] = createSignal( { back: false, forward: false } );
	const menu = createMenu();
	let measurer: HTMLDivElement | undefined;
	let nav: HTMLElement | undefined;
	let strip: HTMLDivElement | undefined;

	const readScroll = () => {
		if ( !strip ) return;
		const end = strip.scrollWidth - strip.clientWidth;
		setCanScroll( { back: strip.scrollLeft > 1, forward: strip.scrollLeft < end - 1 } );
	};

	onMount( () => {
		const measure = () =>
			setWidths(
				[ ...measurer?.children ?? [] ].map( ( tab ) => tab.getBoundingClientRect().width )
			);
		measure();
		void document.fonts.ready.then( measure );
		const resize = new ResizeObserver( () => {
			setAvailable( nav?.clientWidth ?? Infinity );
			readScroll();
		} );
		if ( nav ) resize.observe( nav );
		onCleanup( () => resize.disconnect() );
	} );

	const isMenu = () => props.overflow === "menu";

	const shown = createMemo( () => {
		if ( !isMenu() ) return [ ...props.views ];
		const fitting = fittingTabs( widths(), available(), props.views.indexOf( props.current ) );
		return props.views.filter( ( _, index ) => fitting.includes( index ) );
	} );
	const hidden = () => props.views.filter( ( view ) => !shown().includes( view ) );

	createEffect( on( [ () => props.current, shown ], () => {
		queueMicrotask( () => {
			strip
				?.querySelector( "[role='tab'][aria-selected='true']" )
				?.scrollIntoView( { block: "nearest", inline: "nearest" } );
			readScroll();
		} );
	} ) );

	let glide = 0;
	onCleanup( () => cancelAnimationFrame( glide ) );

	const scrollBy = ( direction: number ) => {
		if ( !strip ) return;
		cancelAnimationFrame( glide );
		const from = strip.scrollLeft;
		const end = strip.scrollWidth - strip.clientWidth;
		const to = Math.min(
			end,
			Math.max( 0, from + direction * strip.clientWidth * scrollShare )
		);
		if ( prefersStill() ) {
			strip.scrollLeft = to;
			return;
		}
		let start: number | null = null;
		const step = ( now: number ) => {
			if ( !strip ) return;
			start ??= now;
			const progress = Math.min( 1, ( now - start ) / scrollGlideMs );
			strip.scrollLeft = from + ( to - from ) * easeOut( progress );
			if ( progress < 1 ) glide = requestAnimationFrame( step );
		};
		glide = requestAnimationFrame( step );
	};

	const scrollWithWheel = ( event: WheelEvent ) => {
		if ( !strip || event.ctrlKey ) return;
		const delta = Math.abs( event.deltaY ) > Math.abs( event.deltaX )
			? event.deltaY
			: event.deltaX;
		event.preventDefault();
		cancelAnimationFrame( glide );
		strip.scrollLeft += event.deltaMode === WheelEvent.DOM_DELTA_LINE
			? delta * lineHeight
			: delta;
	};

	const pick = ( view: View ) => {
		menu.close();
		props.onPick( view );
	};

	const step = ( event: KeyboardEvent ) => {
		const direction = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
		if ( direction === 0 ) return;
		event.preventDefault();
		const count = props.views.length;
		const next =
			props.views[( props.views.indexOf( props.current ) + direction + count ) % count];
		if ( !next ) return;
		props.onPick( next );
		queueMicrotask( () =>
			strip?.querySelector<HTMLButtonElement>( "[role='tab'][aria-selected='true']" )?.focus()
		);
	};

	return (
		<nav ref={ nav } class="viewTabs" aria-label="Views">
			<div ref={ measurer } class="viewTabsMeasure" aria-hidden="true">
				<For each={ props.views }>
					{ ( view ) => (
						<span>
							{ view }
						</span>
					) }
				</For>
			</div>
			<Show when={ !isMenu() }>
				<button
					class="menuButton quiet stripScroll back"
					aria-label="Scroll views back"
					aria-hidden={ !canScroll().back }
					tabIndex={ canScroll().back ? 0 : -1 }
					onClick={ () => scrollBy( -1 ) }
				>
					<Icon name="back" />
				</button>
			</Show>
			<div
				ref={ strip }
				class="viewTabList"
				role="tablist"
				data-fade={ [ canScroll().back && "back", canScroll().forward && "forward" ]
					.filter( Boolean )
					.join( " " ) }
				onKeyDown={ step }
				onScroll={ readScroll }
				onWheel={ scrollWithWheel }
			>
				<For each={ shown() }>
					{ ( view ) => (
						<button
							class="viewTab"
							role="tab"
							aria-selected={ props.current === view }
							tabIndex={ props.current === view ? 0 : -1 }
							onClick={ () => props.onPick( view ) }
						>
							{ view }
						</button>
					) }
				</For>
			</div>
			<Show when={ !isMenu() }>
				<button
					class="menuButton quiet stripScroll forward"
					aria-label="Scroll views forward"
					aria-hidden={ !canScroll().forward }
					tabIndex={ canScroll().forward ? 0 : -1 }
					onClick={ () => scrollBy( 1 ) }
				>
					<Icon name="forward" />
				</button>
			</Show>
			<Show when={ isMenu() && hidden().length > 0 }>
				<div ref={ menu.attach } class="moreViews">
					<button
						class="menuButton quiet"
						aria-label="More views"
						aria-haspopup="menu"
						aria-expanded={ menu.isOpen() }
						onClick={ menu.toggle }
					>
						<Icon name="tools" />
					</button>
					<div class="menu" role="menu" hidden={ !menu.isOpen() }>
						<For each={ hidden() }>
							{ ( view ) => (
								<button
									class="menuItem"
									role="menuitem"
									onClick={ () => pick( view ) }
								>
									{ view }
								</button>
							) }
						</For>
					</div>
				</div>
			</Show>
		</nav>
	);
};
