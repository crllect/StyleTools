import type { JSX } from "solid-js";
import { For, Show, createResource, createSignal } from "solid-js";
import { sendRequest } from "../../../shared/protocol";
import type { ListedScript, UserScriptOperation } from "../../../shared/userScripts";
import { isEverySite, newScriptTemplate, runsOnSite } from "../../../shared/userScripts";
import { WindowOutline } from "../ui/chrome";
import { CodeEditor } from "../ui/codeEditor";
import { ConfirmButton } from "../ui/controls";

type Draft = { id: string | null; code: string };

const Editor = (
	props: { draft: Draft; onSave: ( code: string ) => void; onCancel: () => void }
) => {
	let editor: HTMLTextAreaElement | undefined;
	return (
		<div class="settings" aria-label="Script editor">
			<CodeEditor
				code={ props.draft.code }
				label="Script code"
				ref={ ( element ) => editor = element }
			/>
			<div class="row">
				<button class="miniButton" onClick={ () => props.onSave( editor?.value ?? "" ) }>
					Save script
				</button>
				<button class="textButton" onClick={ props.onCancel }>
					Cancel
				</button>
			</div>
			<WindowOutline strong />
		</div>
	);
};

const ScriptRow = (
	props: {
		script: ListedScript;
		run: ( operation: UserScriptOperation ) => void;
		onEdit: () => void;
	}
) => (
	<div class="scriptRow" aria-label={ props.script.metadata.name }>
		<div class="groupHeader">
			<label class="check">
				<input
					type="checkbox"
					checked={ props.script.enabled }
					onChange={ ( event ) =>
						props.run( {
							kind: "toggle",
							id: props.script.id,
							enabled: event.currentTarget.checked
						} ) }
				/>
				{ props.script.metadata.name }
			</label>
			<div class="row">
				<button class="miniButton" onClick={ props.onEdit }>
					Edit
				</button>
				<ConfirmButton
					label="Delete"
					confirm="Delete this script? This can't be undone."
					yes="Yes, delete"
					onConfirm={ () => props.run( { kind: "delete", id: props.script.id } ) }
				/>
			</div>
		</div>
		<p class="muted small">
			{ props.script.metadata.matches.join( ", " ) || "no @match" } -{" "}
			{ props.script.metadata.runAt.replace( "_", "-" ) }
		</p>
		<Show when={ props.script.error }>
			<p class="errorText">
				{ props.script.error }
			</p>
		</Show>
	</div>
);

const ScriptGroup = (
	props: {
		title: string;
		note?: string;
		scripts: ListedScript[];
		empty: string;
		run: ( operation: UserScriptOperation ) => Promise<void>;
		onEdit: ( script: ListedScript ) => void;
		children?: JSX.Element;
	}
) => (
	<section class="group" aria-label={ props.title }>
		<div class="groupHeader">
			<h3 class="groupTitle">
				{ props.title }{" "}
				<span class="muted">
					{ props.note ?? props.scripts.length }
				</span>
			</h3>
			{ props.children }
		</div>
		<For
			each={ props.scripts }
			fallback={ 
				<p class="muted">
					{ props.empty }
				</p>
			 }
		>
			{ ( script ) => (
				<ScriptRow
					script={ script }
					run={ ( operation ) => void props.run( operation ) }
					onEdit={ () => props.onEdit( script ) }
				/>
			) }
		</For>
		<WindowOutline />
	</section>
);

export const ScriptsView = ( props: { site: string } ) => {
	const [ state, { mutate, refetch } ] = createResource( () =>
		sendRequest( { type: "userScripts", operation: { kind: "list" } } )
	);
	const [ draft, setDraft ] = createSignal<Draft | null>( null );
	const [ permitted, setPermitted ] = createSignal<boolean | null>( null );
	void chrome.permissions.contains( { permissions: [ "userScripts" ] } ).then( setPermitted );

	const run = async ( operation: UserScriptOperation ) => {
		mutate( await sendRequest( { type: "userScripts", operation } ) );
	};
	const save = async ( code: string ) => {
		await run( { kind: "save", id: draft()?.id ?? null, code } );
		setDraft( null );
	};
	const importFile = async ( files: FileList | null ) => {
		const file = files?.[0];
		if ( file ) setDraft( { id: null, code: await file.text() } );
	};
	const scripts = () => state()?.scripts ?? [];
	const globalScripts = () => scripts().filter( ( script ) => isEverySite( script.metadata ) );
	const siteScripts = () =>
		scripts().filter( ( script ) =>
			!isEverySite( script.metadata ) && runsOnSite( script.metadata, props.site )
		);
	const otherScripts = () =>
		scripts().filter( ( script ) =>
			!globalScripts().includes( script ) && !siteScripts().includes( script )
		);
	const startNew = ( site: string | null ) =>
		setDraft( { id: null, code: newScriptTemplate( site ) } );
	const edit = ( script: ListedScript ) => setDraft( { id: script.id, code: script.code } );
	const allow = async () => {
		setPermitted( await chrome.permissions.request( { permissions: [ "userScripts" ] } ) );
		void refetch();
	};

	return (
		<div class="stack" aria-label="Scripts">
			<Show when={ permitted() === false }>
				<div class="settings">
					<p>
						User scripts need one more permission.
					</p>
					<button class="miniButton" onClick={ () => void allow() }>
						Allow user scripts
					</button>
					<WindowOutline strong />
				</div>
			</Show>
			<Show when={ permitted() && state() && !state()?.available }>
				<div class="settings">
					<p>
						Turn on “Allow User Scripts” for StyleTools, then come back.
					</p>
					<div class="row">
						<button
							class="miniButton"
							onClick={ () =>
								void chrome.tabs.create( {
									url: `chrome://extensions/?id=${chrome.runtime.id}`
								} ) }
						>
							Open extension settings
						</button>
						<button class="textButton" onClick={ () => void refetch() }>
							Check again
						</button>
					</div>
					<WindowOutline strong />
				</div>
			</Show>
			<Show when={ state()?.prematureInjection === false }>
				<div class="settings">
					<p>
						Scripts only run with Premature injection on.
					</p>
					<WindowOutline strong />
				</div>
			</Show>
			<Show when={ draft() }>
				{ ( current ) => (
					<Editor
						draft={ current() }
						onSave={ ( code ) => void save( code ) }
						onCancel={ () => setDraft( null ) }
					/>
				) }
			</Show>
			<ScriptGroup
				title="This site"
				note={ props.site }
				scripts={ siteScripts() }
				empty="No scripts for this site yet."
				run={ run }
				onEdit={ edit }
			>
				<button class="miniButton" onClick={ () => startNew( props.site || null ) }>
					New
				</button>
			</ScriptGroup>
			<ScriptGroup
				title="Every site"
				scripts={ globalScripts() }
				empty="No scripts run everywhere."
				run={ run }
				onEdit={ edit }
			>
				<div class="row">
					<button class="miniButton" onClick={ () => startNew( null ) }>
						New
					</button>
					<label class="check">
						Import .user.js
						<input
							type="file"
							accept=".js"
							aria-label="Import a user script"
							onChange={ ( event ) => void importFile( event.currentTarget.files ) }
						/>
					</label>
				</div>
			</ScriptGroup>
			<Show when={ otherScripts().length > 0 }>
				<ScriptGroup
					title="Other sites"
					scripts={ otherScripts() }
					empty=""
					run={ run }
					onEdit={ edit }
				/>
			</Show>
		</div>
	);
};
