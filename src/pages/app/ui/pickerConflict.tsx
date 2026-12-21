import { Show, createSignal, createUniqueId, onCleanup, onMount } from "solid-js";
import { isPickReport, pickChannelName } from "../../../shared/frames/devtools";
import { chromeStops } from "./shapes";

type Point = { x: number; y: number };

const target: Point = { x: 14, y: 4 };
const headLength = 14;
const headAngle = 0.5;
const wobble = 1.6;
const startGap = 12;

const nudged = ( point: Point, x: number, y: number ) => ( { x: point.x + x, y: point.y + y } );

const curve = ( start: Point, bend: Point, end: Point ) =>
	`M ${start.x} ${start.y} Q ${bend.x} ${bend.y} ${end.x} ${end.y}`;

const headPoint = ( end: Point, bend: Point, side: number ) => {
	const angle = Math.atan2( bend.y - end.y, bend.x - end.x ) + side * headAngle;
	return { x: end.x + Math.cos( angle ) * headLength, y: end.y + Math.sin( angle ) * headLength };
};

export const sketchedArrow = ( start: Point, end: Point ) => {
	const bend = { x: end.x, y: start.y };
	const heads = [ -1, 1 ].map( ( side ) => headPoint( end, bend, side ) );
	return [
		curve( start, bend, end ),
		curve(
			nudged( start, wobble, -wobble ),
			nudged( bend, -wobble, wobble ),
			nudged( end, wobble * 0.5, 0 )
		),
		...heads.flatMap( ( head ) => [
			`M ${end.x} ${end.y} L ${head.x} ${head.y}`,
			`M ${end.x + wobble * 0.5} ${end.y} L ${head.x - wobble * 0.5} ${head.y + wobble * 0.5}`
		] )
	];
};

export const PickerConflict = ( props: { tabId: number } ) => {
	const id = createUniqueId();
	const [ isClashing, setClashing ] = createSignal( false );
	const [ isIgnored, setIgnored ] = createSignal( false );
	const [ start, setStart ] = createSignal<Point | null>( null );
	let message: HTMLDivElement | undefined;

	const place = () => {
		const box = message?.getBoundingClientRect();
		setStart( box ? { x: box.left - startGap, y: box.top + box.height / 2 } : null );
	};

	onMount( () => {
		const channel = new BroadcastChannel( pickChannelName );
		channel.addEventListener( "message", ( event: MessageEvent<unknown> ) => {
			if ( !isPickReport( event.data ) || event.data.tabId !== props.tabId ) return;
			if ( event.data.pick === "ours" ) setClashing( true );
			if ( event.data.pick === "selected" ) setClashing( false );
		} );
		const resize = new ResizeObserver( place );
		resize.observe( document.documentElement );
		onCleanup( () => {
			channel.close();
			resize.disconnect();
		} );
	} );

	return (
		<Show when={ isClashing() && !isIgnored() }>
			<div
				class="conflictLayer"
				role="alertdialog"
				aria-label="DevTools' element picker is on"
			>
				<Show when={ start() }>
					{ ( from ) => (
						<svg class="conflictArrow" aria-hidden="true">
							<defs>
								<linearGradient
									id={ `${id}-chrome` }
									gradientUnits="userSpaceOnUse"
									x1={ from().x }
									y1={ from().y }
									x2={ target.x }
									y2={ target.y }
								>
									{ chromeStops.map( ( [ offset, color ] ) => (
										<stop offset={ offset } stop-color={ color } />
									) ) }
								</linearGradient>
							</defs>
							{ sketchedArrow( from(), target ).map( ( d ) => (
								<path
									class="chromeStroke"
									d={ d }
									stroke={ `url(#${id}-chrome)` }
								/>
							) ) }
						</svg>
					) }
				</Show>
				<div
					ref={ ( element ) => {
						message = element;
						queueMicrotask( place );
					} }
					class="conflictMessage"
				>
					<p>
						Turn off DevTools' element picker to avoid conflicts.
					</p>
					<button class="textButton" onClick={ () => setIgnored( true ) }>
						Ignore
					</button>
				</div>
			</div>
		</Show>
	);
};
