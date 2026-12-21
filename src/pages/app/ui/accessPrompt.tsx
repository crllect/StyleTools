import { Show, createResource, createSignal } from "solid-js";
import type { TabStatus } from "../../../shared/protocol";
import { blocksFiles as readBlocksFiles, fileUrl, grantAllSites, grantSite, openExtensionSettings, webPage } from "../../access";
import { WindowOutline } from "./chrome";
import { Check } from "./controls";

export const AccessPrompt = (
	props: { status: TabStatus | null; readPageUrl?: () => Promise<string | null> }
) => {
	const [ pageUrl ] = createResource(
		() =>
			props.status && ( !props.status.siteAccess || fileUrl.test( props.status.url ) )
				? props.status
				: null,
		async ( status ) => status.url || await props.readPageUrl?.() || null
	);
	const [ blocksFiles ] = createResource(
		() => fileUrl.test( pageUrl() ?? "" ) || null,
		readBlocksFiles
	);
	const [ reloads, setReloads ] = createSignal( true );
	const isWebPage = () => webPage.test( pageUrl() ?? "" );
	const isReadableFile = () => fileUrl.test( pageUrl() ?? "" ) && blocksFiles() === false;
	const needsAccess = () =>
		Boolean( props.status && !props.status.siteAccess && ( isWebPage() || isReadableFile() ) );
	const allowThisSite = () => {
		const url = pageUrl();
		if ( url ) void grantSite( url, reloads() );
	};
	return (
		<>
			<Show when={ blocksFiles() }>
				<div class="promptLayer" role="dialog" aria-modal="true" aria-label="File access">
					<section class="settings prompt">
						<h3 class="settingsTitle">
							Local files are blocked
						</h3>
						<p>
							Turn on “Allow access to file URLs” for StyleTools to use it on files.
						</p>
						<div class="row">
							<button class="button primary" onClick={ openExtensionSettings }>
								Open extension settings
							</button>
						</div>
						<WindowOutline strong />
					</section>
				</div>
			</Show>
			<Show when={ needsAccess() }>
				<div class="promptLayer" role="dialog" aria-modal="true" aria-label="Site access">
					<section class="settings prompt">
						<h3 class="settingsTitle">
							Where should StyleTools run?
						</h3>
						<p>
							It reads and adjusts pages only while you use it. Nothing is collected
							or sent.
						</p>
						<div class="row">
							<Show when={ isWebPage() }>
								<button class="button primary" onClick={ allowThisSite }>
									This site
								</button>
							</Show>
							<button
								class="button"
								classList={ { primary: !isWebPage() } }
								title="Also inspects inside iframes and catches animations from their first frame"
								onClick={ () => void grantAllSites( reloads() ) }
							>
								All sites
							</button>
						</div>
						<Check label="Reload pages" checked={ reloads() } onChange={ setReloads } />
						<WindowOutline strong />
					</section>
				</div>
			</Show>
		</>
	);
};
