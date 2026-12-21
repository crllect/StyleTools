import { Show, createEffect, createSignal, onCleanup } from "solid-js";
import type { LayerState, PointerTool } from "../../shared/layer";
import type { NodeRef } from "../../shared/properties";
import { createColorFormatSession } from "./colorFormatSession";
import type { TabConnection } from "./connection";
import { createTabConnection } from "./connection";
import { createPreferences } from "./preferences";
import { createTabOrder } from "./tabOrder";
import type { TokenStore } from "./tokenStore";
import { createTokenStore } from "./tokenStore";
import { listenToToolKeys } from "./toolKeys";
import { AccessPrompt } from "./ui/accessPrompt";
import { TabFrame } from "./ui/chrome";
import { followCodeLines } from "./ui/codeLines";
import { PickerConflict } from "./ui/pickerConflict";
import { Rail } from "./ui/rail";
import { ViewTabs } from "./ui/viewTabs";
import { ChangesView } from "./views/changesView";
import { ColorsView } from "./views/colors/colorsView";
import { ComponentsView } from "./views/componentsView";
import { HomeView } from "./views/homeView";
import type { TokenLookup } from "./views/inspect/inspectView";
import { InspectView } from "./views/inspect/inspectView";
import { MeasureView } from "./views/measureView";
import { MotionView } from "./views/motion/motionView";
import { pauseDelaySeconds } from "./views/pageControls";
import { PageView } from "./views/pageView";
import { ProfileView } from "./views/profileView";
import { ScriptsView } from "./views/scriptsView";
import { SiteView } from "./views/siteView";
import { TokensView } from "./views/tokensView";

export const views = [
	"Home",
	"Inspect",
	"Measure",
	"Components",
	"Colors",
	"Motion",
	"Page",
	"Changes",
	"Tokens",
	"Site",
	"Scripts",
	"Record"
] as const;

type View = typeof views[number];

const modeForView: Partial<Record<View, PointerTool>> = {
	Inspect: "select",
	Measure: "measure",
	Components: "capture",
	Colors: "pick"
};

const viewForMode: Record<PointerTool, View | null> = {
	select: "Inspect",
	measure: "Measure",
	capture: "Components",
	pick: "Colors"
};

const offText = ( error: string | null ) =>
	error ? `StyleTools couldn't start on this page: ${error}` : "StyleTools is off on this page.";

export const NothingSelected = ( props: { connection: TabConnection } ) => {
	const status = () => props.connection.status();
	return (
		<section class="card">
			<p class="muted">
				{ status()?.layerActive
					? "Nothing selected - press V and click, or pick a node in Elements"
					: offText( status()?.layerError ?? null ) }
			</p>
			<Show when={ !status()?.layerActive }>
				<button class="button primary" onClick={ props.connection.showLayer }>
					{ status()?.layerError ? "Try again" : "Turn on" }
				</button>
			</Show>
		</section>
	);
};

export const createTokenLookup = ( tokens: TokenStore ): TokenLookup =>
(
	property,
	value,
	preferred,
	frame
) => {
	const match = tokens.matchFor( property, value, preferred, frame );
	return match ? match.path.join( "/" ) : null;
};

type AppProps = {
	tabId: number;
	onReveal?: ( node: NodeRef ) => void;
	readPageUrl?: () => Promise<string | null>;
};

export const StyleToolsApp = ( props: AppProps ) => {
	const [ view, setView ] = createSignal<View>( "Home" );
	const store = createPreferences();
	followCodeLines( store );
	const connection = createTabConnection( props.tabId, () => setView( "Components" ) );
	const colorFormat = createColorFormatSession( store, connection );
	chrome.devtools.network.onNavigated.addListener( colorFormat.forget );
	onCleanup( () => chrome.devtools.network.onNavigated.removeListener( colorFormat.forget ) );
	const { status, selection, capture } = connection;
	const tabs = createTabOrder( views );
	const tokens = createTokenStore();
	tokens.followSelection( connection, () => view() === "Tokens" );

	let hadAccess: boolean | null = null;
	createEffect( () => {
		const access = status()?.siteAccess;
		if ( access === undefined ) return;
		if ( hadAccess === false && access ) connection.showLayer();
		hadAccess = access;
	} );

	const pickView = ( next: View ) => {
		setView( next );
		const layer = status()?.layer;
		if ( !store.preferences().linkToolsAndViews || !layer ) return;
		const wantsTimer = next === "Motion";
		if ( layer.timer !== wantsTimer ) connection.tool( "timer" );
		const mode = modeForView[next] ?? null;
		if ( layer.mode !== mode ) connection.mode( mode );
	};

	let previousLayer: LayerState | null = null;
	createEffect( () => {
		const layer = status()?.layer ?? null;
		const previous = previousLayer;
		previousLayer = layer;
		if ( !layer || !previous || !store.preferences().linkToolsAndViews ) return;
		const startedMode = layer.mode !== previous.mode && layer.mode !== null;
		const stoppedMode = previous.mode !== null && layer.mode === null ? previous.mode : null;
		const startedTimer = layer.timer && !previous.timer;
		const stoppedTimer = previous.timer && !layer.timer;
		if ( startedMode && layer.mode ) {
			if ( layer.timer ) connection.tool( "timer" );
			setView( viewForMode[layer.mode] ?? view() );
		} else if ( stoppedMode && view() === viewForMode[stoppedMode] ) {
			setView( "Home" );
		} else if ( stoppedTimer && view() === "Motion" ) {
			setView( "Home" );
		} else if ( startedTimer ) {
			if ( layer.mode ) connection.mode( null );
			setView( "Motion" );
		}
	} );

	let previousSelector: string | null = null;
	createEffect( () => {
		const current = selection();
		const selector = current?.selector ?? null;
		const isNewPick = selector !== previousSelector && !current?.isFollowed;
		if ( selector && isNewPick && view() === "Home" ) setView( "Inspect" );
		previousSelector = selector;
	} );

	const isLive = () => Boolean( status()?.scriptable && status()?.layerActive );
	const liveLayer = () => isLive() ? status()?.layer ?? null : null;

	listenToToolKeys( isLive, {
		toggle: connection.tool,
		holdPassThrough: connection.holdPassThrough
	} );

	return (
		<div class="shell">
			<Rail layer={ liveLayer() } onToggle={ connection.tool } />
			<main class="app">
				<div class="appTop">
					<div class="tabsRow">
						<Show when={ status()?.scriptable }>
							<ViewTabs
								views={ tabs.order() }
								current={ view() }
								overflow={ store.preferences().tabOverflow }
								onPick={ pickView }
							/>
						</Show>
					</div>
				</div>
				<div class="appBody">
					<Show
						when={ status()?.scriptable
							&& !status()?.layerActive
							&& ( view() !== "Home" || status()?.layerError ) }
					>
						<NothingSelected connection={ connection } />
					</Show>
					<Show when={ view() === "Home" }>
						<HomeView connection={ connection } store={ store } tabs={ tabs } />
					</Show>
					<Show when={ isLive() && view() === "Inspect" }>
						<Show
							when={ selection() }
							fallback={ <NothingSelected connection={ connection } /> }
						>
							{ ( current ) => (
								<InspectView
									properties={ current() }
									connection={ connection }
									onReveal={ props.onReveal }
									tokenFor={ createTokenLookup( tokens ) }
									usesOf={ tokens.usesOf }
									lengthUnit={ store.preferences().lengthUnit }
								/>
							) }
						</Show>
					</Show>
					<Show when={ isLive() && view() === "Measure" }>
						<MeasureView
							connection={ connection }
							lengthUnit={ store.preferences().lengthUnit }
						/>
					</Show>
					<Show when={ isLive() && view() === "Colors" }>
						<ColorsView
							tabId={ props.tabId }
							store={ store }
							connection={ connection }
							colorFormat={ colorFormat }
						/>
					</Show>
					<Show when={ isLive() && view() === "Page" }>
						<PageView connection={ connection } />
					</Show>
					<Show when={ isLive() && view() === "Changes" }>
						<ChangesView connection={ connection } />
					</Show>
					<Show when={ isLive() && view() === "Motion" }>
						<MotionView
							tabId={ props.tabId }
							act={ connection.motion }
							onPauseLater={ () => connection.pausePage( true, pauseDelaySeconds ) }
						/>
					</Show>
					<Show when={ status()?.scriptable && view() === "Tokens" ? status() : null }>
						{ ( current ) => (
							<TokensView
								store={ tokens }
								tabId={ current().tabId }
								url={ current().url }
								connection={ connection }
							/>
						) }
					</Show>
					<Show when={ status()?.scriptable && view() === "Components" }>
						<ComponentsView
							capture={ capture() }
							tabId={ props.tabId }
							store={ store }
							onStopRecording={ () => connection.mode( null ) }
						/>
					</Show>
					<Show when={ status()?.scriptable && view() === "Site" }>
						<SiteView tabId={ props.tabId } />
					</Show>
					<Show when={ status()?.scriptable && view() === "Record" }>
						<ProfileView
							tabId={ props.tabId }
							site={ status()?.hostname ?? "" }
							url={ status()?.url ?? "" }
							layerActive={ status()?.layerActive ?? false }
							store={ store }
							onStart={ () => connection.mode( null ) }
							act={ connection.motion }
						/>
					</Show>
					<Show when={ view() === "Scripts" }>
						<ScriptsView site={ status()?.hostname ?? "" } />
					</Show>
				</div>
			</main>
			<TabFrame />
			<AccessPrompt status={ status() } readPageUrl={ props.readPageUrl } />
			<PickerConflict tabId={ props.tabId } />
		</div>
	);
};
