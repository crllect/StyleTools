import { For, Show, createEffect, createMemo, createSignal, onCleanup } from "solid-js";
import type { MotionAction, MotionDetail, MotionRow, MotionSnapshot } from "../../../../shared/motion/motion";
import { fastestRate, frameMs, motionRates, rateFromSlider, rateSliderSteps, scrubRangeMs, sliderFromRate, slowestRate } from "../../../../shared/motion/motion";
import { sendRequest } from "../../../../shared/protocol";
import { createPolled } from "../../polled";
import { WindowOutline } from "../../ui/chrome";
import { Check, Control, Settings } from "../../ui/controls";
import { EasingCurve } from "../../ui/easingCurve";
import { Icon } from "../../ui/icon";
import { CssCode } from "../../ui/syntax";
import { pauseDelaySeconds } from "../pageControls";
import { barLeftCss, barSpanOf, barWidthCss, hasKnownLength, iterationShare, playheadLeftCss, playheadPlaceOf, progressAtPointer, rowWindowOf } from "./timelineScale";

type Act = ( action: MotionAction ) => void;

const pollMs = 150;

const rateLabel = ( rate: number ) => ( rate === 0 ? "Pause" : `${rate}×` );

const secondsText = ( milliseconds: number ) => `${( milliseconds / 1000 ).toFixed( 2 )} s`;

const maxProgress = 0.999;
const keyStep = 0.01;
const largeKeyStep = 0.1;

const clamp = ( value: number, low: number, high: number ) =>
	Math.min( Math.max( value, low ), high );

export const DraggableRange = (
	props: {
		label: string;
		min: number;
		max: number;
		step: number;
		value: number;
		disabled?: boolean;
		class?: string;
		title?: string;
		onInput: ( value: number ) => void;
		onReset?: () => void;
	}
) => {
	let input: HTMLInputElement | undefined;
	let isDragging = false;
	createEffect( () => {
		const value = props.value;
		if ( input && !isDragging ) input.value = String( value );
	} );
	return (
		<input
			ref={ input }
			class={ props.class }
			type="range"
			min={ props.min }
			max={ props.max }
			step={ props.step }
			disabled={ props.disabled }
			aria-label={ props.label }
			title={ props.title }
			onDblClick={ () => props.onReset?.() }
			onPointerDown={ () => isDragging = true }
			onPointerUp={ () => isDragging = false }
			onBlur={ () => isDragging = false }
			onInput={ ( event ) => props.onInput( event.currentTarget.valueAsNumber ) }
		/>
	);
};

const rowKeyOf = ( row: MotionRow ) => `${row.frame?.token ?? ""}:${row.id}`;

const metaOf = ( row: MotionRow ) =>
	[
		...( row.frame?.label ? [ row.frame.label ] : [] ),
		row.kind,
		row.target,
		...( row.duration > 0 ? [ secondsText( row.duration ) ] : [] ),
		...( row.iterations === null && row.duration > 0 ? [ "loops" ] : [] )
	]
		.join( " - " );

const TimelineRow = (
	props: { row: MotionRow; windowMs: number; isSelected: boolean; act: Act }
) => {
	const row = () => props.row;
	const [ heldProgress, setHeldProgress ] = createSignal<number | null>( null );
	const span = () => barSpanOf( row(), props.windowMs );
	const barStyle = () => ( {
		left: barLeftCss( span(), props.windowMs ),
		width: barWidthCss( span(), props.windowMs ),
		"background-size": `${iterationShare( row() ) * 100}% 100%`
	} );
	const playheadStyle = () => ( {
		left: playheadLeftCss(
			playheadPlaceOf( row(), props.windowMs, heldProgress() ),
			span(),
			props.windowMs
		)
	} );
	const frame = () => row().frame?.token ?? null;
	const toggleSelected = () =>
		props.act( { kind: "select", id: props.isSelected ? null : row().id, frame: frame() } );
	const scrub = ( progress: number ) => {
		setHeldProgress( progress );
		props.act( { kind: "scrub", id: row().id, frame: frame(), progress } );
	};
	let releaseTimer: ReturnType<typeof setTimeout> | undefined;
	const endScrub = () => {
		props.act( { kind: "scrubEnd" } );
		clearTimeout( releaseTimer );
		releaseTimer = setTimeout( () => setHeldProgress( null ), pollMs * 2 );
	};
	onCleanup( () => clearTimeout( releaseTimer ) );
	let track: HTMLDivElement | undefined;
	let bar: HTMLDivElement | undefined;
	let isDragging = false;
	const progressAt = ( clientX: number ) => {
		const box = bar?.getBoundingClientRect();
		return box ? Math.min( progressAtPointer( clientX, box ), maxProgress ) : 0;
	};
	const startDrag = ( event: PointerEvent ) => {
		if ( !row().canScrub || event.button !== 0 ) return;
		event.preventDefault();
		track?.setPointerCapture( event.pointerId );
		isDragging = true;
		clearTimeout( releaseTimer );
		scrub( progressAt( event.clientX ) );
	};
	const drag = ( event: PointerEvent ) => {
		if ( isDragging ) scrub( progressAt( event.clientX ) );
	};
	const stopDrag = () => {
		if ( !isDragging ) return;
		isDragging = false;
		endScrub();
	};
	const stepWithKeys = ( event: KeyboardEvent ) => {
		if ( !row().canScrub ) return;
		const amount = event.shiftKey ? largeKeyStep : keyStep;
		const from = heldProgress() ?? row().progress;
		const next = event.key === "ArrowRight"
			? from + amount
			: event.key === "ArrowLeft"
			? from - amount
			: event.key === "Home"
			? 0
			: event.key === "End"
			? maxProgress
			: null;
		if ( next === null ) return;
		event.preventDefault();
		scrub( clamp( next, 0, maxProgress ) );
		endScrub();
	};
	let isHovered = false;
	const setHovered = ( hovered: boolean ) => {
		isHovered = hovered;
		props.act( { kind: "hover", id: hovered ? row().id : null, frame: frame() } );
	};
	onCleanup( () => {
		if ( isHovered ) props.act( { kind: "hover", id: null, frame: null } );
	} );
	return (
		<div
			class="timelineRow"
			data-selected={ props.isSelected }
			onPointerEnter={ () => setHovered( true ) }
			onPointerLeave={ () => setHovered( false ) }
		>
			<button
				class="timelineName"
				aria-pressed={ props.isSelected }
				title={ `${row().rawName}\n${metaOf( row() )}` }
				onClick={ toggleSelected }
			>
				<span class="timelineLabel">
					{ row().name }
				</span>
				<span class="timelineMeta">
					{ metaOf( row() ) }
				</span>
			</button>
			<div
				ref={ track }
				class="timelineTrack"
				role="slider"
				aria-label={ `Scrub ${row().name}` }
				aria-valuemin={ 0 }
				aria-valuemax={ 100 }
				aria-valuenow={ Math.round( ( heldProgress() ?? row().progress ) * 100 ) }
				aria-disabled={ !row().canScrub }
				tabIndex={ row().canScrub ? 0 : -1 }
				data-scrubbable={ row().canScrub }
				onPointerDown={ startDrag }
				onPointerMove={ drag }
				onPointerUp={ stopDrag }
				onLostPointerCapture={ stopDrag }
				onKeyDown={ stepWithKeys }
			>
				<div class="timelineLane">
					<div
						ref={ bar }
						class="timelineBar"
						data-open-ended={ !hasKnownLength( row() ) }
						style={ barStyle() }
					/>
				</div>
				<div class="timelinePlayhead" style={ playheadStyle() } />
			</div>
		</div>
	);
};

const Detail = ( props: { detail: MotionDetail } ) => {
	const [ copied, setCopied ] = createSignal( false );
	const copy = async () => {
		await navigator.clipboard.writeText( props.detail.keyframes );
		setCopied( true );
		setTimeout( () => setCopied( false ), 900 );
	};
	return (
		<section class="group" aria-label="Selected animation">
			<div class="groupHeader">
				<h3 class="groupTitle">
					{ props.detail.name }
				</h3>
				<button class="miniButton" onClick={ () => void copy() }>
					{ copied() ? "Copied" : "Copy @keyframes" }
				</button>
			</div>
			<div class="row">
				<EasingCurve samples={ props.detail.easingSamples } />
				<code class="selector">
					{ props.detail.easing }
				</code>
			</div>
			<CssCode css={ props.detail.keyframes } />
			<WindowOutline />
		</section>
	);
};

export const Timeline = ( props: { snapshot: MotionSnapshot; act: Act; title?: string } ) => {
	const rowsById = createMemo( () =>
		new Map( props.snapshot.rows.map( ( row ) => [ rowKeyOf( row ), row ] ) )
	);
	const ids = createMemo( () => props.snapshot.rows.map( rowKeyOf ) );
	const selectedKey = () =>
		props.snapshot.selectedId === null
			? null
			: `${props.snapshot.selectedFrame ?? ""}:${props.snapshot.selectedId}`;
	return (
		<section class="group" aria-label="Timeline">
			<h3 class="groupTitle">
				{ props.title ?? "Timeline" }
			</h3>
			<Show
				when={ ids().length > 0 }
				fallback={ 
					<p class="muted small">
						No animations, transitions or media right now.
					</p>
				 }
			>
				<div class="timeline">
					<For each={ ids() }>
						{ ( id ) => (
							<Show when={ rowsById().get( id ) }>
								{ ( row ) => (
									<TimelineRow
										row={ row() }
										windowMs={ rowWindowOf( row() ) }
										isSelected={ selectedKey() === id }
										act={ props.act }
									/>
								) }
							</Show>
						) }
					</For>
				</div>
			</Show>
			<WindowOutline />
		</section>
	);
};

const Controls = (
	props: { snapshot: MotionSnapshot; act: Act; onPauseLater: () => void }
) => {
	const rate = () => props.snapshot.rate;
	const timer = () => props.snapshot.timer;
	const setRate = ( next: number ) => {
		props.act( { kind: "rate", rate: next } );
		if ( next === 1 ) props.act( { kind: "timer", enabled: false } );
	};
	const scrubOffset = () => props.snapshot.scrubOffset;
	const offsetText = () => `${scrubOffset() >= 0 ? "+" : ""}${secondsText( scrubOffset() )}`;
	const stepBy = ( milliseconds: number ) => () => props.act( { kind: "step", milliseconds } );
	const scrubAll = ( offset: number ) => props.act( { kind: "scrubAll", offset } );
	return (
		<Settings title="Playback">
			<Control label="Speed">
				<div class="row wrap">
					<For each={ motionRates }>
						{ ( option ) => (
							<button
								class="miniButton"
								aria-pressed={ timer() && rate() === option }
								onClick={ () => setRate( option ) }
							>
								{ rateLabel( option ) }
							</button>
						) }
					</For>
				</div>
				<div class="row scrubAll">
					<DraggableRange
						label="Speed"
						title="Double-click for 1×"
						min={ 0 }
						max={ rateSliderSteps }
						step={ 1 }
						value={ sliderFromRate( rate() ) }
						onInput={ ( position ) => setRate( rateFromSlider( position ) ) }
						onReset={ () => setRate( 1 ) }
					/>
					<input
						class="input narrow"
						type="number"
						min={ slowestRate }
						max={ fastestRate }
						step="0.05"
						aria-label="Exact speed"
						value={ rate() }
						onChange={ ( event ) => {
							const typed = event.currentTarget.valueAsNumber;
							if ( Number.isFinite( typed ) ) {
								setRate( Math.min( Math.max( typed, slowestRate ), fastestRate ) );
							}
						} }
						onDblClick={ () => setRate( 1 ) }
					/>
					<span class="small">
						×{ timer() ? "" : " (off)" }
					</span>
				</div>
			</Control>
			<Control label="Step">
				<div class="stepper">
					<button
						class="miniButton square"
						aria-label="Step back one frame"
						onClick={ stepBy( -frameMs ) }
					>
						<Icon name="back" />
					</button>
					<span>
						Frame
					</span>
					<button
						class="miniButton square"
						aria-label="Step forward one frame"
						onClick={ stepBy( frameMs ) }
					>
						<Icon name="forward" />
					</button>
				</div>
			</Control>
			<Control label="Pause">
				<button class="miniButton" onClick={ props.onPauseLater }>
					Pause in { pauseDelaySeconds } s
				</button>
			</Control>
			<Control label="Scrub all">
				<div class="row scrubAll">
					<DraggableRange
						label="Scrub everything"
						min={ -scrubRangeMs }
						max={ scrubRangeMs }
						step={ 10 }
						value={ scrubOffset() }
						title="Double-click to go back to where it paused"
						onInput={ scrubAll }
						onReset={ () => scrubAll( 0 ) }
					/>
					<span class="small">
						{ offsetText() }
					</span>
				</div>
			</Control>
		</Settings>
	);
};

const Scripted = ( props: { snapshot: MotionSnapshot; act: Act } ) => {
	const scripted = () => props.snapshot.scripted;
	const scaleDates = () => props.snapshot.scaleDates;
	return (
		<Settings title="Canvas, WebGL and GSAP" label="Scripted animation">
			<Control label="Scale">
				<Check
					label="Scripted clocks"
					checked={ scripted() }
					onChange={ ( enabled ) => props.act( { kind: "scripted", enabled } ) }
				/>
				<Check
					label="Date.now"
					checked={ scaleDates() }
					onChange={ ( enabled ) => props.act( { kind: "scaleDates", enabled } ) }
				/>
			</Control>
		</Settings>
	);
};

export const createMotionPoll = ( tabId: number, scope: "page" | "selection" ) =>
	createPolled( () => sendRequest( { type: "motionSnapshot", tabId, scope } ), pollMs );

export const MotionView = (
	props: { tabId: number; act: Act; onPauseLater: () => void }
) => {
	const { value: snapshot } = createMotionPoll( props.tabId, "page" );

	return (
		<Show
			when={ snapshot() }
			fallback={ 
				<section class="card">
					<p class="muted">
						Reading the page's motion
					</p>
				</section>
			 }
		>
			{ ( current ) => (
				<div class="motion" aria-label="Motion">
					<Controls
						snapshot={ current() }
						act={ props.act }
						onPauseLater={ props.onPauseLater }
					/>
					<Scripted
						snapshot={ current() }
						act={ props.act }
					/>
					<Timeline snapshot={ current() } act={ props.act } />
					<Show when={ current().detail }>
						{ ( detail ) => <Detail detail={ detail() } /> }
					</Show>
				</div>
			) }
		</Show>
	);
};
