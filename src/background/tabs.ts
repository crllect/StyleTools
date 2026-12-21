import type { ComponentCapture } from "../shared/capture/components";
import { componentStates } from "../shared/capture/components";
import type { StoredCapture } from "../shared/capture/storedCapture";
import { splitCapture } from "../shared/capture/storedCapture";
import { isChangeIdList } from "../shared/changes";
import type { LayerState } from "../shared/layer";
import { isToolToggle, pointerTools } from "../shared/layer";
import { isMotionAction } from "../shared/motion/motion";
import { colorFormats } from "../shared/preferences";
import { isNodeRef } from "../shared/properties";
import type { ElementProperties } from "../shared/properties";
import type { PanelCommand, PanelMessage, RuntimeCommand, TabStatus } from "../shared/protocol";
import { isToolViewAction } from "../shared/toolViews";
import { isFiniteNumber, isOneOf, isShortText } from "../shared/validate";

const variableScopes = [ "element", "root" ] as const;
import { hasSiteAccess } from "./access";
import { forgetPendingFiles, inTabOrder, keepPendingFiles, sweepPendingFiles } from "./storage/pendingFiles";
import { keepsChanges } from "./storage/persistence";

const scriptableUrl = /^(https?|file):/;
const panelsByTab = new Map<number, Set<chrome.runtime.Port>>();
const layerKeyFor = ( tabId: number ) => `layer:${tabId}`;
const selectionKeyFor = ( tabId: number ) => `selection:${tabId}`;
const componentKeyFor = ( tabId: number ) => `component:${tabId}`;
const layerStateKeyFor = ( tabId: number ) => `layerState:${tabId}`;
const layerErrorKeyFor = ( tabId: number ) => `layerError:${tabId}`;

const hostnameOf = ( url: string ) => ( URL.canParse( url ) ? new URL( url ).hostname : "" );

const readSession = async <Value>( key: string ) => {
	const stored = await chrome.storage.session.get( key );
	return stored[key] as Value | undefined;
};

const statusOf = async ( tabId: number ): Promise<TabStatus> => {
	const tab = await chrome.tabs.get( tabId );
	const url = tab.url ?? "";
	const hostname = hostnameOf( url );
	return {
		tabId,
		url,
		hostname,
		scriptable: scriptableUrl.test( url ),
		siteAccess: await hasSiteAccess( url ),
		layerActive: await readSession<boolean>( layerKeyFor( tabId ) ) ?? false,
		layerError: await readSession<string>( layerErrorKeyFor( tabId ) ) ?? null,
		keepsChanges: await keepsChanges( tabId ),
		layer: await readSession<LayerState>( layerStateKeyFor( tabId ) ) ?? null
	};
};

const postToPanels = ( tabId: number, message: PanelMessage ) => {
	for ( const port of panelsByTab.get( tabId ) ?? [] ) port.postMessage( message );
};

export const watchedTabIds = () =>
	[ ...panelsByTab ].filter( ( [ , ports ] ) => ports.size > 0 ).map( ( [ tabId ] ) => tabId );

export const announceStatus = async ( tabId: number ) => {
	if ( !panelsByTab.has( tabId ) ) return;
	postToPanels( tabId, { kind: "status", status: await statusOf( tabId ).catch( () => null ) } );
};

export const setLayerActive = async ( tabId: number, active: boolean ) => {
	await chrome.storage.session.set( { [layerKeyFor( tabId )]: active } );
	await chrome.storage.session.remove( layerErrorKeyFor( tabId ) );
	if ( !active ) {
		await chrome.storage.session.remove( layerStateKeyFor( tabId ) );
		await setSelection( tabId, null );
	}
	await announceStatus( tabId );
	return true;
};

export const setLayerError = async ( tabId: number, reason: string ) => {
	await chrome.storage.session.set( {
		[layerKeyFor( tabId )]: false,
		[layerErrorKeyFor( tabId )]: reason
	} );
	await announceStatus( tabId );
	return true;
};

export const setLayerState = async ( tabId: number, state: LayerState ) => {
	await chrome.storage.session.set( { [layerStateKeyFor( tabId )]: state } );
	await announceStatus( tabId );
	return true;
};

export const setSelection = async ( tabId: number, selection: ElementProperties | null ) => {
	await chrome.storage.session.set( { [selectionKeyFor( tabId )]: selection } );
	postToPanels( tabId, { kind: "selection", selection } );
	return true;
};

export const setCapturedComponent = ( tabId: number, capture: ComponentCapture ) =>
	inTabOrder( tabId, async () => {
		const { stored, files } = splitCapture( capture );
		await keepPendingFiles( tabId, files );
		await chrome.storage.session.set( { [componentKeyFor( tabId )]: stored } );
		postToPanels( tabId, { kind: "component", capture: stored } );
		return true;
	} );

const forgetCapturedComponent = ( tabId: number ) =>
	inTabOrder( tabId, async () => {
		await chrome.storage.session.remove( componentKeyFor( tabId ) );
		await forgetPendingFiles( tabId );
		postToPanels( tabId, { kind: "component", capture: null } );
	} );

export const sweepCapturedFiles = () =>
	sweepPendingFiles( async ( tabId ) =>
		await readSession<StoredCapture>( componentKeyFor( tabId ) ) !== undefined
	);

const sendToTopFrame = ( tabId: number, command: RuntimeCommand ) =>
	void chrome.tabs.sendMessage( tabId, command, { frameId: 0 } ).catch( () => null );

const watch = async ( port: chrome.runtime.Port, tabId: number ) => {
	for ( const ports of panelsByTab.values() ) ports.delete( port );
	panelsByTab.set( tabId, ( panelsByTab.get( tabId ) ?? new Set() ).add( port ) );
	port.postMessage(
		{
			kind: "status",
			status: await statusOf( tabId ).catch( () => null )
		} satisfies PanelMessage
	);
	const selection = await readSession<ElementProperties | null>( selectionKeyFor( tabId ) )
		?? null;
	port.postMessage( { kind: "selection", selection } satisfies PanelMessage );
	const capture = await readSession<StoredCapture>( componentKeyFor( tabId ) ) ?? null;
	port.postMessage( { kind: "component", capture } satisfies PanelMessage );
};

const maxPauseDelaySeconds = 10;

const runtimeCommandOf = ( command: PanelCommand ): RuntimeCommand | null => {
	if ( command.kind === "motion" && isMotionAction( command.action ) ) {
		return { type: "runtime:motion", action: command.action };
	}
	if ( command.kind === "forceState" && isOneOf( componentStates, command.state ) ) {
		return { type: "runtime:forceState", state: command.state };
	}
	if (
		command.kind === "pausePage"
		&& typeof command.paused === "boolean"
		&& isFiniteNumber( command.delaySeconds )
	) {
		return {
			type: "runtime:pausePage",
			paused: command.paused,
			delaySeconds: Math.min( Math.max( command.delaySeconds, 0 ), maxPauseDelaySeconds )
		};
	}
	if ( command.kind === "tool" && isToolToggle( command.tool ) ) {
		return { type: "runtime:tool", tool: command.tool };
	}
	if (
		command.kind === "mode"
		&& ( command.mode === null || isOneOf( pointerTools, command.mode ) )
	) {
		return { type: "runtime:mode", mode: command.mode };
	}
	if ( command.kind === "holdPassThrough" && typeof command.held === "boolean" ) {
		return { type: "runtime:holdPassThrough", held: command.held };
	}
	if ( command.kind === "toolAction" && isToolViewAction( command.view ) ) {
		return { type: "runtime:toolAction", view: command.view };
	}
	if (
		command.kind === "setVariable"
		&& isOneOf( variableScopes, command.scope )
		&& isShortText( command.name )
		&& command.name.startsWith( "--" )
		&& ( command.value === null || isShortText( command.value ) )
	) {
		return {
			type: "runtime:setVariable",
			scope: command.scope,
			name: command.name,
			value: command.value
		};
	}
	if (
		command.kind === "previewTree" && ( command.node === null || isNodeRef( command.node ) )
	) {
		return { type: "runtime:previewTree", node: command.node };
	}
	if ( command.kind === "selectNode" && isNodeRef( command.node ) ) {
		return { type: "runtime:selectNode", node: command.node };
	}
	if ( command.kind === "keepOnReload" && typeof command.enabled === "boolean" ) {
		return { type: "runtime:keepOnReload", enabled: command.enabled };
	}
	if (
		command.kind === "colorFormat"
		&& ( command.format === null || isOneOf( colorFormats, command.format ) )
	) {
		return { type: "runtime:colorFormat", format: command.format };
	}
	if ( command.kind === "reset" ) return { type: "runtime:reset" };
	if ( command.kind === "revertChanges" && isChangeIdList( command.ids ) ) {
		return { type: "runtime:revertChanges", ids: [ ...command.ids ] };
	}
	return null;
};

export const acceptPanelPort = ( port: chrome.runtime.Port ) => {
	port.onMessage.addListener( ( command: PanelCommand ) => {
		if ( command.kind === "watch" ) {
			void watch( port, command.tabId );
		}
		const runtimeCommand = runtimeCommandOf( command );
		if ( runtimeCommand ) sendToTopFrame( command.tabId, runtimeCommand );
		if ( runtimeCommand?.type === "runtime:reset" ) {
			void forgetCapturedComponent( command.tabId );
		}
	} );
	port.onDisconnect.addListener( () => {
		for ( const ports of panelsByTab.values() ) ports.delete( port );
	} );
};

export const forgetTabState = async ( tabId: number ) => {
	await chrome.storage.session.remove( [
		layerKeyFor( tabId ),
		selectionKeyFor( tabId ),
		componentKeyFor( tabId ),
		layerStateKeyFor( tabId ),
		layerErrorKeyFor( tabId )
	] );
	await inTabOrder( tabId, () => forgetPendingFiles( tabId ) );
};
