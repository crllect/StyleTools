import { Match, Show, Switch, createResource, createSignal, onCleanup } from "solid-js";
import { render } from "solid-js/web";
import { readPrematureInjection } from "../shared/prematureInjection";
import { sendRequest } from "../shared/protocol";
import { blocksFiles, fileUrl, grantAllSites, grantSite, hasAllSites, hasSite, hostnameOf, openExtensionSettings, revokeSite, watchPermissions, webPage } from "./access";
import { Check } from "./app/ui/controls";

type Access = {
	url: string;
	allSites: boolean;
	site: boolean;
	filesBlocked: boolean;
};

const readActiveUrl = async () =>
	( await chrome.tabs.query( { active: true, currentWindow: true } ) )[0]?.url ?? "";

const readAccess = async (): Promise<Access> => {
	const url = await readActiveUrl();
	return {
		url,
		allSites: await hasAllSites(),
		site: await hasSite( url ),
		filesBlocked: fileUrl.test( url ) && await blocksFiles()
	};
};

const SiteAccess = ( props: { access: Access; onChange: () => void } ) => {
	const [ reloads, setReloads ] = createSignal( true );
	const [ keepsSwitch, setKeepsSwitch ] = createSignal( false );
	const isWebPage = () => webPage.test( props.access.url );
	const hasSiteSwitch = () =>
		isWebPage() && !props.access.allSites && ( props.access.site || keepsSwitch() );

	const setSite = async ( enabled: boolean ) => {
		if ( enabled ) {
			if ( await grantSite( props.access.url, reloads() ) ) setKeepsSwitch( true );
		} else {
			setKeepsSwitch( true );
			await revokeSite( props.access.url );
		}
		props.onChange();
	};

	const allowAllSites = async () => {
		await grantAllSites( reloads() );
		props.onChange();
	};

	return (
		<Switch>
			<Match when={ props.access.filesBlocked }>
				<section class="card">
					<p>
						Turn on “Allow access to file URLs” for StyleTools to use it on files.
					</p>
					<div class="row">
						<button class="button primary" onClick={ openExtensionSettings }>
							Open extension settings
						</button>
					</div>
				</section>
			</Match>
			<Match when={ hasSiteSwitch() }>
				<section class="card">
					<label class="switch">
						<span>
							On { hostnameOf( props.access.url ) }
						</span>
						<input
							type="checkbox"
							checked={ props.access.site }
							onChange={ ( event ) => void setSite( event.currentTarget.checked ) }
						/>
					</label>
					<button class="textButton" onClick={ () => void allowAllSites() }>
						Allow on all sites
					</button>
				</section>
			</Match>
			<Match
				when={ !props.access.allSites && !props
					.access
					.site && ( isWebPage() || fileUrl.test( props.access.url ) ) }
			>
				<section class="card">
					<p>
						Where should StyleTools run?
					</p>
					<div class="row">
						<Show when={ isWebPage() }>
							<button class="button primary" onClick={ () => void setSite( true ) }>
								Allow on this site
							</button>
						</Show>
						<button
							class="button"
							classList={ { primary: !isWebPage() } }
							onClick={ () => void allowAllSites() }
						>
							Allow on all sites
						</button>
					</div>
					<Check label="Reload pages" checked={ reloads() } onChange={ setReloads } />
				</section>
			</Match>
		</Switch>
	);
};

const Popup = () => {
	const [ access, { refetch } ] = createResource( readAccess );
	const [ prematureInjection, { mutate } ] = createResource( readPrematureInjection );
	const refresh = () => void refetch();

	onCleanup( watchPermissions( refresh ) );

	const setPrematureInjection = async ( enabled: boolean ) => {
		mutate( enabled );
		await sendRequest( { type: "setPrematureInjection", enabled } );
	};

	return (
		<main class="popup">
			<header class="popupHeader">
				<img class="popupLogo" src="../../icons/icon.svg" alt="" />
				<h1>
					StyleTools
				</h1>
				<button
					class="miniButton popupLibrary"
					onClick={ () => void sendRequest( { type: "openLibrary" } ) }
				>
					Library
				</button>
			</header>
			<Show when={ access() }>
				{ ( current ) => <SiteAccess access={ current() } onChange={ refresh } /> }
			</Show>
			<Show when={ prematureInjection() !== undefined }>
				<label class="switch card">
					<span>
						Premature injection
					</span>
					<input
						type="checkbox"
						checked={ prematureInjection() }
						onChange={ ( event ) =>
							setPrematureInjection( event.currentTarget.checked ) }
					/>
				</label>
			</Show>
			<p class="popupFooter muted">
				Open in DevTools
			</p>
		</main>
	);
};

const app = document.getElementById( "app" );
if ( app ) render( () => <Popup />, app );
