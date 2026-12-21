import { Show, createMemo, createResource, createSignal, onCleanup, onMount } from "solid-js";
import type { LibraryEntry } from "../library/model";
import { blankDocumentOf, playSavedRecording, readRecording } from "../library/savedRecording";
import { WindowOutline } from "../pages/app/ui/chrome";
import { ReplayControls } from "../pages/app/views/motion/replayControls";
import type { ReplayState } from "../shared/motion/motion";
import type { SavedRecording } from "../shared/motion/recording";
import { replayHashOf, replayPagePath } from "../shared/motion/recording";
import { frameFactsOf, unreadableSheetsOf, withFrameFacts } from "../tools/motion/recording/savedFrames";
import type { FrameReplays } from "./recordingFrames";
import { replayFrames } from "./recordingFrames";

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

	const fit = () => {
		if ( !stage || !frame || stage.clientWidth === 0 ) return;
		const scale = Math.min( 1, stage.clientWidth / width() );
		frame.style.transform = `scale(${scale})`;
		stage.style.height = `${height() * scale}px`;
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
		<>
			<section class="group" aria-label="Recording">
				<div class="groupHeader">
					<h3 class="groupTitle">
						Recording
					</h3>
					<button
						class="textButton"
						onClick={ () =>
							void chrome.tabs.create( {
								url: chrome.runtime.getURL(
									`${replayPagePath}#${replayHashOf( props.entry.id )}`
								)
							} ) }
					>
						Open in a new tab
					</button>
				</div>
				<div ref={ stage } class="recordingStage">
					<iframe
						ref={ frame }
						class="recordingFrame"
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
				<Show when={ unreadableSheets() > 0 }>
					<p class="muted small">
						{ sheetsText( unreadableSheets() ) }
					</p>
				</Show>
				<WindowOutline />
			</section>
			<Show when={ state() }>
				{ ( current ) => (
					<ReplayControls
						recording={ current() }
						slowFrames={ [] }
						seek={ ( time ) => playing?.player.seek( time ) }
						play={ ( direction, speed ) => playing?.player.play( direction, speed ) }
					/>
				) }
			</Show>
		</>
	);
};

export const RecordingWindows = ( props: { entry: LibraryEntry } ) => {
	const [ saved ] = createResource( () => props.entry, readRecording );
	return (
		<Show
			when={ saved() }
			fallback={ 
				<Show when={ saved.state === "ready" }>
					<p class="muted empty">
						This recording can't be read.
					</p>
				</Show>
			 }
		>
			{ ( recording ) => (
				<RecordingReplay
					saved={ recording() }
					entry={ props.entry }
				/>
			) }
		</Show>
	);
};
