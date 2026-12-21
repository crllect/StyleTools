import { isPickReport, pickChannelName } from "../../shared/frames/devtools";
import { devtoolsSessionPortName } from "../../shared/prematureInjection";
import { sendRequest } from "../../shared/protocol";
import { mayEvaluate, pickFromElements, restoreElementsSelection } from "./inspected";

const panelPage = "pages/devtools/panel.html";
const sidebarPage = "pages/devtools/sidebar.html";
const iconPath = "icons/icon32.png";
const sessionReconnectMs = 500;
const sessionKeepAliveMs = 20_000;
const tabId = chrome.devtools.inspectedWindow.tabId;
let isPanelShown = false;

const showLayer = () => void sendRequest( { type: "showLayer", tabId } );

const holdSession = ( fresh: boolean ) => {
	if ( !chrome.runtime.id ) return;
	const port = chrome.runtime.connect( { name: devtoolsSessionPortName } );
	port.postMessage( { tabId, fresh } );
	const keepAlive = setInterval(
		() => port.postMessage( { keepAlive: true } ),
		sessionKeepAliveMs
	);
	port.onDisconnect.addListener( () => {
		clearInterval( keepAlive );
		setTimeout( () => holdSession( false ), sessionReconnectMs );
	} );
};

holdSession( true );

chrome.devtools.panels.create( "StyleTools", iconPath, panelPage, ( panel ) => {
	panel.onShown.addListener( () => {
		isPanelShown = true;
		showLayer();
	} );
	panel.onHidden.addListener( () => isPanelShown = false );
} );

chrome.devtools.network.onNavigated.addListener( () => {
	void sendRequest( { type: "devtoolsNavigated", tabId } );
	if ( isPanelShown ) setTimeout( showLayer, 300 );
} );

chrome.devtools.panels.elements.createSidebarPane( "StyleTools", ( sidebar ) => {
	void sidebar.setPage( sidebarPage );
} );

const pickChannel = new BroadcastChannel( pickChannelName );

let isRestoring = false;

const reportPick = async () => {
	if ( isRestoring ) {
		isRestoring = false;
		return;
	}
	if ( !await mayEvaluate( tabId ) ) return;
	const pick = await pickFromElements();
	if ( pick === "ours" ) {
		isRestoring = true;
		await restoreElementsSelection();
	}
	const report = { tabId, pick };
	if ( isPickReport( report ) ) pickChannel.postMessage( report );
};

chrome.devtools.panels.elements.onSelectionChanged.addListener( () => void reportPick() );
