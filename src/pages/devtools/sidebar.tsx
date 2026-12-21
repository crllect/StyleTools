import { Show } from "solid-js";
import { render } from "solid-js/web";
import { serveEngineJobs } from "../../worker/host";
import { NothingSelected, createTokenLookup } from "../app/app";
import { createTabConnection } from "../app/connection";
import { createPreferences } from "../app/preferences";
import { createTokenStore } from "../app/tokenStore";
import { listenToToolKeys } from "../app/toolKeys";
import { InspectView } from "../app/views/inspect/inspectView";
import { selectFromElements } from "./inspected";
import { guardForwardedKeys } from "./keyGuard";

const Sidebar = () => {
	const connection = createTabConnection( chrome.devtools.inspectedWindow.tabId );
	const tokens = createTokenStore();
	const store = createPreferences();
	tokens.followSelection( connection );
	listenToToolKeys(
		() => Boolean( connection.status()?.scriptable && connection.status()?.layerActive ),
		{ toggle: connection.tool, holdPassThrough: connection.holdPassThrough }
	);
	return (
		<main class="stack">
			<Show
				when={ connection.selection() }
				fallback={ <NothingSelected connection={ connection } /> }
			>
				{ ( current ) => (
					<InspectView
						properties={ current() }
						connection={ connection }
						tokenFor={ createTokenLookup( tokens ) }
						usesOf={ tokens.usesOf }
						lengthUnit={ store.preferences().lengthUnit }
					/>
				) }
			</Show>
		</main>
	);
};

void selectFromElements( true );
const app = document.getElementById( "app" );
guardForwardedKeys();
serveEngineJobs( { reconnects: true } );
if ( app ) render( () => <Sidebar />, app );
