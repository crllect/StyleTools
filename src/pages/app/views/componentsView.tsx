import { Show, createEffect, createSignal, on } from "solid-js";
import { announceLibraryChange } from "../../../library/changes";
import { dataUrlReaderOf, pendingFolderOf } from "../../../library/files";
import type { Category } from "../../../library/model";
import { isCategory } from "../../../library/model";
import { addEntry } from "../../../library/store";
import type { ComponentCapture, HandlerSource } from "../../../shared/capture/components";
import type { StoredCapture } from "../../../shared/capture/storedCapture";
import { joinCapture } from "../../../shared/capture/storedCapture";
import { capturedHandlers } from "../../devtools/inspected";
import type { PreferenceStore } from "../preferences";
import { Check, Control, Settings } from "../ui/controls";
import { ComponentWindows } from "./componentParts";

const categoryOf = ( kind: string ): Category => ( isCategory( kind ) ? kind : "Other" );

const SaveBar = ( props: { capture: ComponentCapture; onStopRecording: () => void } ) => {
	const [ name, setName ] = createSignal( props.capture.name );
	const [ status, setStatus ] = createSignal( "" );
	const isSameCapture = ( capture: ComponentCapture, previous: ComponentCapture | undefined ) =>
		( previous?.isFinishing === true || previous?.isRecordingInteraction === true )
		&& previous.className === capture.className
		&& previous.sourceUrl === capture.sourceUrl;
	createEffect( on( () => props.capture, ( capture, previous ) => {
		if ( isSameCapture( capture, previous ) ) return;
		setName( capture.name );
		setStatus( "" );
	} ) );
	const save = async () => {
		const capture = { ...props.capture, name: name().trim() || props.capture.name };
		await addEntry( {
			name: capture.name,
			category: categoryOf( capture.kind ),
			html: capture.html,
			css: capture.code.css,
			size: capture.size,
			sourceUrl: capture.sourceUrl,
			sourceTitle: capture.sourceTitle,
			component: capture,
			screen: null,
			tokens: null,
			recording: null,
			page: null
		}, null );
		announceLibraryChange();
		setStatus( `Saved "${capture.name}" to Library.` );
	};
	const progress = () => {
		if ( props.capture.isFinishing ) return "Capturing the image and assets";
		if ( props.capture.isRecordingInteraction ) return "Recording interaction";
		return status();
	};
	return (
		<section class="card">
			<div class="row">
				<input
					class="input"
					aria-label="Component name"
					value={ name() }
					onInput={ ( event ) => setName( event.currentTarget.value ) }
				/>
				<Show
					when={ props.capture.isRecordingInteraction }
					fallback={ 
						<button
							class="miniButton"
							disabled={ props.capture.isFinishing }
							onClick={ () => void save() }
						>
							Save to Library
						</button>
					 }
				>
					<button class="miniButton" onClick={ () => props.onStopRecording() }>
						Stop
					</button>
				</Show>
			</div>
			<Show when={ progress() }>
				{ ( text ) => (
					<p class="muted small" role="status">
						{ text() }
					</p>
				) }
			</Show>
		</section>
	);
};

const CaptureSettings = ( props: { store: PreferenceStore } ) => (
	<Settings title="Capture" label="Capture settings">
		<Control label="JavaScript">
			<Check
				label="Copy JS"
				checked={ props
					.store
					.preferences()
					.copiesJavaScript }
				onChange={ ( on ) =>
					props
						.store
						.set( "copiesJavaScript", on ) }
			/>
		</Control>
	</Settings>
);

const capturesJavaScript = ( store: PreferenceStore ) => store.preferences().copiesJavaScript;

const createHandlerReader = (
	props: { capture: Pick<ComponentCapture, "isFinishing"> | null; store: PreferenceStore }
) => {
	const [ handlers, setHandlers ] = createSignal<HandlerSource[]>( [] );
	let reading = 0;
	createEffect( on( () => props.capture?.isFinishing === true, ( isNew ) => {
		if ( !isNew ) return;
		const current = ++reading;
		setHandlers( [] );
		if ( !capturesJavaScript( props.store ) ) return;
		void capturedHandlers().then( ( found ) => {
			if ( current === reading ) setHandlers( found );
		} );
	} ) );
	return ( capture: ComponentCapture ) =>
		capture.handlers.length > 0 || handlers().length === 0
			? capture
			: { ...capture, handlers: handlers() };
};

const createJoinedCapture = ( props: { capture: StoredCapture | null; tabId: number } ) => {
	const [ joined, setJoined ] = createSignal<ComponentCapture | null>( null );
	let reading = 0;
	createEffect( on( () => props.capture, ( stored ) => {
		const current = ++reading;
		if ( !stored ) {
			setJoined( null );
			return;
		}
		void joinCapture( stored, dataUrlReaderOf( pendingFolderOf( props.tabId ) ) ).then(
			( capture ) => {
				if ( current === reading ) setJoined( capture );
			}
		);
	} ) );
	return joined;
};

const NoComponent = () => (
	<section class="card">
		<h2>
			No component yet
		</h2>
	</section>
);

export const ComponentsView = (
	props: {
		capture: StoredCapture | null;
		tabId: number;
		store: PreferenceStore;
		onStopRecording: () => void;
	}
) => {
	const joined = createJoinedCapture( props );
	const withHandlers = createHandlerReader( props );
	const shown = () => {
		const capture = joined();
		return capture ? withHandlers( capture ) : null;
	};
	return (
		<>
			<CaptureSettings store={ props.store } />
			<Show
				when={ shown() }
				fallback={ props.capture ? null : <NoComponent /> }
			>
				{ ( capture ) => (
					<div
						class="components"
						aria-label="Component"
						data-name={ capture().name }
					>
						<SaveBar capture={ capture() } onStopRecording={ props.onStopRecording } />
						<ComponentWindows capture={ capture() } store={ props.store } showsLive />
					</div>
				) }
			</Show>
		</>
	);
};
