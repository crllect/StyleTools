import { For, Show, createMemo, createResource, createSignal, onCleanup } from "solid-js";
import { listRuns, runIdOf, saveRun } from "../../../library/archive";
import type { LibraryEntry } from "../../../library/model";
import type { MotionAction } from "../../../shared/motion/motion";
import { replayHashOf, replayPagePath } from "../../../shared/motion/recording";
import type { FunctionTime, ProfileData, ProfileMeta } from "../../../shared/profile";
import { formatMetric, functionNameOf, functionPlaceOf, metrics, profileReportOf, shortPlaceOf, timePerFunction } from "../../../shared/profile";
import { sendRequest } from "../../../shared/protocol";
import { saveRecording, sourceOfTab } from "../librarySaves";
import { createBuildLabel } from "../pageVersion";
import type { PreferenceStore } from "../preferences";
import { WindowOutline } from "../ui/chrome";
import { Check, Control, Settings } from "../ui/controls";
import { createMotionPoll } from "./motion/motionView";
import { ReplayControls } from "./motion/replayControls";
import { PageCaptureControls } from "./pageCaptureControls";

const reportPage = "pages/report/report.html";

const openReport = ( hash: string ) =>
	void chrome.tabs.create( { url: chrome.runtime.getURL( `${reportPage}#${hash}` ) } );

const Summary = ( props: { profile: ProfileData } ) => (
	<section class="group" aria-label="Latest profile">
		<h3 class="groupTitle">
			Latest profile
		</h3>
		<div class="fields">
			<For each={ metrics }>
				{ ( metric ) => (
					<div class="field">
						<span class="fieldLabel">
							{ metric.label }
						</span>
						<span class="fieldValue">
							{ formatMetric(
								metric
									.read(
										props
											.profile
									),
								metric
									.unit
							) }
						</span>
					</div>
				) }
			</For>
		</div>
		<Show
			when={ props
				.profile
				.javascript
				.longFrames[0] }
		>
			{ ( frame ) => (
				<p class="small">
					Slowest frame { Math.round(
						frame()
							.duration
					) } ms - { frame()
						.scripts
						.map( ( script ) =>
							`${
								script.name || "(anonymous)"
							} in ${script.source || script.invoker}`
						)
						.join( ", " ) }
				</p>
			) }
		</Show>
		<WindowOutline />
	</section>
);

const FunctionRow = ( props: { entry: FunctionTime } ) => (
	<tr>
		<td>
			{ functionNameOf( props.entry ) }
		</td>
		<td title={ functionPlaceOf( props.entry ) }>
			{ shortPlaceOf( functionPlaceOf( props.entry ) ) }
		</td>
		<td>
			{ Math.round( props.entry.duration ) } ms
		</td>
	</tr>
);

const FunctionTimes = ( props: { entries: FunctionTime[] } ) => (
	<section class="group" aria-label="Time per function">
		<h3 class="groupTitle">
			Time per function
		</h3>
		<table class="dataTable">
			<thead>
				<tr>
					<th>
						Function
					</th>
					<th>
						File
					</th>
					<th>
						Time
					</th>
				</tr>
			</thead>
			<tbody>
				<For
					each={ props
						.entries }
				>
					{ ( entry ) => <FunctionRow entry={ entry } /> }
				</For>
			</tbody>
		</table>
		<WindowOutline />
	</section>
);

export const ProfileView = (
	props: {
		tabId: number;
		site: string;
		url: string;
		layerActive: boolean;
		store: PreferenceStore;
		onStart: () => void;
		act: ( action: MotionAction ) => void;
	}
) => {
	const { value: motion } = createMotionPoll( props.tabId, "page" );
	const recording = () => motion()?.recording ?? null;
	const buildLabel = createBuildLabel( props );
	const { label, setLabel, fill: fillLabel } = buildLabel;
	const [ status, setStatus ] = createSignal( "" );
	const [ latest, setLatest ] = createSignal<ProfileData | null>( null );
	const [ chosen, setChosen ] = createSignal<string[]>( [] );
	const functionTimes = createMemo( () => {
		const profile = latest();
		return profile ? timePerFunction( profile ) : [];
	} );
	const [ runs, { refetch } ] = createResource(
		() => props.site,
		async ( site ) => ( await listRuns( site ) ).filter( ( run ) => run.kind === "profile" )
	);

	const [ measuresPerformance, setMeasuresPerformance ] = createSignal( true );
	const [ isMeasuring, setMeasuring ] = createSignal( false );
	const [ startedAt, setStartedAt ] = createSignal<number | null>( null );
	const [ elapsed, setElapsed ] = createSignal( 0 );
	let ticker: ReturnType<typeof setInterval> | undefined;
	onCleanup( () => clearInterval( ticker ) );

	const start = async () => {
		await fillLabel( false );
		if ( measuresPerformance() ) {
			const started = await sendRequest( { type: "profileStart", tabId: props.tabId } );
			if ( !started ) {
				setStatus( "Couldn't start on this page" );
				return;
			}
		}
		setMeasuring( measuresPerformance() );
		props.onStart();
		props.act( { kind: "record", on: true } );
		setStatus( "" );
		setStartedAt( Date.now() );
		setElapsed( 0 );
		ticker = setInterval( () => setElapsed( Date.now() - ( startedAt() ?? Date.now() ) ), 250 );
	};

	const stop = async () => {
		clearInterval( ticker );
		setStartedAt( null );
		props.act( { kind: "record", on: false } );
		if ( !isMeasuring() ) {
			setStatus( "" );
			return;
		}
		setStatus( "Reading the session" );
		const result = await sendRequest( {
			type: "profileStop",
			tabId: props.tabId,
			label: label()
		} );
		if ( !result ) {
			setStatus( "The page navigated during the session; start again" );
			return;
		}
		const meta: ProfileMeta = {
			id: runIdOf( result.createdAt ),
			url: result.url,
			title: result.title,
			label: result.label,
			createdAt: result.createdAt,
			kind: "profile"
		};
		await saveRun( props.site, meta, {
			"report.html": profileReportOf( result ),
			"profile.json": JSON.stringify( result )
		} );
		setLatest( result );
		setStatus( "Saved" );
		void refetch();
	};

	const [ isSaving, setSaving ] = createSignal( false );
	const [ savedRecording, setSavedRecording ] = createSignal<
		{ startedAt: number; entry: LibraryEntry } | null
	>( null );
	const savedEntry = ( startedAt: number | undefined ) => {
		const saved = savedRecording();
		return saved && saved.startedAt === startedAt ? saved.entry : null;
	};
	const saveReplay = async () => {
		const startedAt = recording()?.startedAt;
		const known = savedEntry( startedAt );
		if ( known ) return known;
		setSaving( true );
		setStatus( "Saving the recording" );
		const saved = await saveRecording( props.tabId, await sourceOfTab( props.tabId ) ).catch(
			() => null
		);
		setStatus( saved ? "Saved to Library" : "Couldn't save the recording" );
		setSaving( false );
		if ( saved && startedAt !== undefined ) {
			setSavedRecording( { startedAt, entry: saved } );
		}
		return saved;
	};
	const openReplayTab = async () => {
		const saved = await saveReplay();
		if ( saved ) {
			void chrome.tabs.create( {
				url: chrome.runtime.getURL( `${replayPagePath}#${replayHashOf( saved.id )}` )
			} );
		}
	};

	const toggleChosen = ( id: string, isChosen: boolean ) =>
		setChosen( ( current ) =>
			isChosen
				? [ ...current.filter( ( other ) => other !== id ), id ].slice( -2 )
				: current.filter( ( other ) => other !== id )
		);

	return (
		<div class="stack" aria-label="Record">
			<Settings title="Record">
				<Control label="Build label">
					<input
						class="input"
						placeholder="feature-branch, after lazy images"
						aria-label="Build label"
						value={ label() }
						onInput={ ( event ) => setLabel( event.currentTarget.value ) }
					/>
				</Control>
				<Control label="Record">
					<Check
						label="Measure performance"
						checked={ measuresPerformance() }
						onChange={ setMeasuresPerformance }
					/>
					<Check
						label="Canvas frames"
						checked={ recording()?.recordsCanvas ?? false }
						onChange={ ( on ) => props.act( { kind: "recordCanvas", on } ) }
					/>
				</Control>
				<div class="row">
					<button
						class="miniButton"
						aria-pressed={ startedAt() !== null }
						onClick={ () => void ( startedAt() === null ? start() : stop() ) }
					>
						{ startedAt() === null ? "Start recording" : "Stop" }
					</button>
					<Show when={ startedAt() !== null }>
						<span class="small">
							{ ( elapsed() / 1000 ).toFixed( 1 ) } s
						</span>
					</Show>
					<span class="muted small" aria-live="polite">
						{ status() }
					</span>
				</div>
			</Settings>
			<PageCaptureControls
				store={ props.store }
				tabId={ props.tabId }
				buildLabel={ buildLabel }
			/>
			<Show when={ recording()?.phase === "replay" ? recording() : null }>
				{ ( current ) => (
					<ReplayControls
						recording={ current() }
						slowFrames={ latest()?.javascript.longFrames ?? [] }
						seek={ ( time ) => props.act( { kind: "replaySeek", time } ) }
						play={ ( direction, speed ) =>
							props.act( { kind: "replayPlay", direction, speed } ) }
					>
						<button
							class="miniButton"
							disabled={ isSaving() }
							onClick={ () => props.act( { kind: "replayLeave" } ) }
						>
							Leave replay
						</button>
						<button
							class="miniButton"
							disabled={ isSaving() }
							onClick={ () => void saveReplay() }
						>
							Save recording
						</button>
						<button
							class="miniButton"
							disabled={ isSaving() }
							onClick={ () => void openReplayTab() }
						>
							Open in a new tab
						</button>
					</ReplayControls>
				) }
			</Show>
			<Show when={ latest() }>
				{ ( current ) => <Summary profile={ current() } /> }
			</Show>
			<Show when={ functionTimes().length > 0 }>
				<FunctionTimes entries={ functionTimes() } />
			</Show>
			<section class="group" aria-label="Profiles">
				<div class="groupHeader">
					<h3 class="groupTitle">
						Profiles{" "}
						<span class="muted">
							{ runs()?.length ?? 0 }
						</span>
					</h3>
					<div class="row">
						<button
							class="miniButton"
							disabled={ chosen().length !== 2 }
							onClick={ () => {
								const [ first, second ] = chosen();
								if ( first && second ) {
									openReport(
										`compare/${props.site}/${first}/${second}`
									);
								}
							} }
						>
							Compare
						</button>
						<button class="textButton" onClick={ () => openReport( "" ) }>
							Archive
						</button>
					</div>
				</div>
				<For
					each={ runs() ?? [] }
					fallback={ 
						<p class="muted small">
							No profiles yet. They're kept for 3 days.
						</p>
					 }
				>
					{ ( run ) => (
						<div class="variableRow">
							<input
								type="checkbox"
								aria-label={ `Compare ${run.id}` }
								checked={ chosen().includes( run.id ) }
								onChange={ ( event ) =>
									toggleChosen( run.id, event.currentTarget.checked ) }
							/>
							<span class="variableName">
								{ new Date( run.createdAt ).toLocaleString() }
							</span>
							<span class="muted small">
								{ run.label }
							</span>
							<button
								class="textButton"
								onClick={ () =>
									openReport(
										`run/${props.site}/profile/${run.id}`
									) }
							>
								Open
							</button>
						</div>
					) }
				</For>
				<WindowOutline />
			</section>
		</div>
	);
};
