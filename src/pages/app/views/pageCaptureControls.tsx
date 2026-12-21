import { Show, createSignal } from "solid-js";
import type { PageCaptureResult } from "../../../shared/capture/pageCapture";
import type { Preferences } from "../../../shared/preferences";
import { sendRequest } from "../../../shared/protocol";
import type { BuildLabel } from "../pageVersion";
import type { PreferenceStore } from "../preferences";
import { Check, Control, Settings } from "../ui/controls";

type PageOption = keyof Pick<
	Preferences,
	"savesEdits" | "savesVideos" | "savesText" | "linksInNewTab"
>;

const pageStatusOf = ( result: PageCaptureResult | null ) => {
	if ( !result ) return "Couldn't reach the page";
	if ( !result.saved ) return result.reason;
	if ( result.missingAssets === 0 ) return "Saved";
	return `Saved without ${result.missingAssets} ${
		result.missingAssets === 1 ? "asset" : "assets"
	}`;
};

export const PageCaptureControls = (
	props: { store: PreferenceStore; tabId: number; buildLabel: BuildLabel }
) => {
	const { label, fill } = props.buildLabel;
	const [ attachesProfile, setAttachesProfile ] = createSignal( false );
	const [ isRunning, setRunning ] = createSignal( false );
	const [ status, setStatus ] = createSignal( "" );
	const capture = async () => {
		setRunning( true );
		setStatus( "" );
		await fill( false );
		const preferences = props.store.preferences();
		const result = await sendRequest( {
			type: "capturePage",
			tabId: props.tabId,
			label: label(),
			attachesProfile: attachesProfile(),
			options: {
				savesEdits: preferences.savesEdits,
				savesVideos: preferences.savesVideos,
				savesText: preferences.savesText,
				linksInNewTab: preferences.linksInNewTab
			}
		} );
		setStatus( pageStatusOf( result ) );
		setRunning( false );
	};
	const pageOption = (
		option: PageOption,
		labelText: string
	) => (
		<Check
			label={ labelText }
			checked={ props
				.store
				.preferences()[option] }
			onChange={ ( on ) =>
				props
					.store
					.set( option, on ) }
		/>
	);
	return (
		<Settings title="Page capture" label="Page capture">
			<Control label="Page">
				<div class="row">
					<button
						class="miniButton"
						disabled={ isRunning() }
						onClick={ () => void capture() }
					>
						{ isRunning() ? "Capturing" : "Capture page" }
					</button>
					<Show when={ status() }>
						<span class="muted" role="status">
							{ status() }
						</span>
					</Show>
				</div>
			</Control>
			<Control label="Save">
				{ pageOption( "savesEdits", "Edits" ) }
				{ pageOption( "savesVideos", "Videos" ) }
				{ pageOption( "savesText", "Text" ) }
			</Control>
			<Control label="Links">
				{ pageOption( "linksInNewTab", "Open in a new tab" ) }
			</Control>
			<Control label="Build">
				<Check
					label="Latest profile"
					checked={ attachesProfile() }
					onChange={ setAttachesProfile }
				/>
			</Control>
		</Settings>
	);
};
