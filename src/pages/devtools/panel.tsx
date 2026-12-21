import { render } from "solid-js/web";
import { serveEngineJobs } from "../../worker/host";
import { StyleToolsApp } from "../app/app";
import { inspectedPageUrl, revealInElements } from "./inspected";
import { guardForwardedKeys } from "./keyGuard";

guardForwardedKeys();
serveEngineJobs( { reconnects: true } );

const app = document.getElementById( "app" );
if ( app ) {
	render(
		() => (
			<StyleToolsApp
				tabId={ chrome.devtools.inspectedWindow.tabId }
				onReveal={ ( node ) => void revealInElements( node ) }
				readPageUrl={ inspectedPageUrl }
			/>
		),
		app
	);
}
