import { Show, createEffect, createMemo, createResource, createSignal, onCleanup, onMount } from "solid-js";
import { render } from "solid-js/web";
import type { FrameReplays } from "../../gallery/recordingFrames";
import { replayFrames } from "../../gallery/recordingFrames";
import type { LibraryEntry } from "../../library/model";
import { displayEntryName } from "../../library/model";
import { blankDocumentOf, playSavedRecording, readRecording } from "../../library/savedRecording";
import { listEntries } from "../../library/store";
import type { ReplayState } from "../../shared/motion/motion";
import type { SavedRecording } from "../../shared/motion/recording";
import { replayEntryIdOf } from "../../shared/motion/recording";
import { frameFactsOf, unreadableSheetsOf, withFrameFacts } from "../../tools/motion/recording/savedFrames";
import { ReplayControls } from "../app/views/motion/replayControls";

type Playing = NonNullable<ReturnType<typeof playSavedRecording>>;

const sheetsText = ( count: number ) =>
	count === 1 ? "1 style sheet couldn't be read" : `${count} style sheets couldn't be read`;

const RecordingReplay = ( props: { saved: SavedRecording; entry: LibraryEntry } ) => {
	const [ state, setState ] = createSignal<ReplayState | null>( null );
	const frameFacts = createMemo( () => frameFactsOf( props.saved ) );
	const unreadableSheets = () => unreadableSheetsOf( props.saved );
	let playing: Playing | null = null;
	let frames: FrameReplays | null = null;
	let stage: HTMLDivElement | undefined;
	let frame: HTMLIFrameElement | undefined;
	const width = () => props.saved.viewport.width;
	const height = () => props.saved.viewport.height;

	createEffect( () => {
		document.title = displayEntryName( props.entry.name ) || "StyleTools Replay";
	} );

	const fit = () => {
		if ( !stage || !frame ) return;
		const availableWidth = stage.clientWidth;
		const availableHeight = stage.clientHeight;
		if ( availableWidth === 0 || availableHeight === 0 ) return;
		const scale = Math.min( 1, availableWidth / width(), availableHeight / height() );
		frame.style.transform = `scale(${scale})`;
		frame.style.left = `${Math.max( ( availableWidth - width() * scale ) / 2, 0 )}px`;
		frame.style.top = `${Math.max( ( availableHeight - height() * scale ) / 2, 0 )}px`;
	};

	const showState = () => {
		const current = playing?.player.state() ?? null;
		if ( current ) frames?.follow( current );
		setState( current ? withFrameFacts( current, frameFacts() ) : null );
	};

	const release = () => {
		frames?.release();
		playing?.release();
		frames = null;
		playing = null;
	};

	const start = () => {
		release();
		playing = frame ? playSavedRecording( frame, props.saved, showState ) : null;
		const doc = frame?.contentDocument;
		frames = playing && doc ? replayFrames( doc, props.saved ) : null;
		showState();
	};

	onMount( () => {
		const observer = new ResizeObserver( fit );
		if ( stage ) observer.observe( stage );
		onCleanup( () => observer.disconnect() );
	} );
	onCleanup( release );

	return (
		<div class="replayShell">
			<div ref={ stage } class="replayStage">
				<iframe
					ref={ frame }
					class="replayFrame"
					sandbox="allow-same-origin"
					inert
					title={ props.entry.name }
					style={ { width: `${width()}px`, height: `${height()}px` } }
					srcdoc={ blankDocumentOf( props.saved ) }
					onLoad={ () => {
						start();
						fit();
					} }
				/>
			</div>
			<div class="replayControls">
				<Show when={ unreadableSheets() > 0 }>
					<p class="muted small">
						{ sheetsText( unreadableSheets() ) }
					</p>
				</Show>
				<Show when={ state() }>
					{ ( current ) => (
						<ReplayControls
							recording={ current() }
							slowFrames={ [] }
							seek={ ( time ) => playing?.player.seek( time ) }
							play={ ( direction, speed ) =>
								playing?.player.play( direction, speed ) }
						/>
					) }
				</Show>
			</div>
		</div>
	);
};

const ReplayApp = () => {
	const [ hash, setHash ] = createSignal( location.hash );
	const followHash = () => setHash( location.hash );
	window.addEventListener( "hashchange", followHash );
	onCleanup( () => window.removeEventListener( "hashchange", followHash ) );
	const entryId = () => replayEntryIdOf( hash() );
	const [ loaded ] = createResource( entryId, async ( id ) => {
		if ( !id ) return null;
		const entry = ( await listEntries() ).find( ( candidate ) => candidate.id === id ) ?? null;
		if ( !entry ) return null;
		const saved = await readRecording( entry );
		return saved ? { entry, saved } : null;
	} );
	return (
		<Show
			when={ loaded() }
			fallback={ 
				<Show when={ entryId() === null || loaded.state === "ready" }>
					<p class="muted replayMessage">
						{ entryId()
							? "This recording can't be read."
							: "No recording in the address." }
					</p>
				</Show>
			 }
		>
			{ ( found ) => <RecordingReplay saved={ found().saved } entry={ found().entry } /> }
		</Show>
	);
};

const app = document.getElementById( "app" );
if ( app ) render( () => <ReplayApp />, app );
