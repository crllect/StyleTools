import { createSignal, onCleanup } from "solid-js";
import type { ComponentState } from "../../shared/capture/components";
import type { StoredCapture } from "../../shared/capture/storedCapture";
import type { PointerTool, ToolToggle } from "../../shared/layer";
import type { MotionAction } from "../../shared/motion/motion";
import type { ColorFormat } from "../../shared/preferences";
import type { ElementProperties, NodeRef } from "../../shared/properties";
import type { PanelCommand, PanelMessage, TabStatus, VariableScope } from "../../shared/protocol";
import { panelPortName, sendRequest } from "../../shared/protocol";
import type { ToolViewAction } from "../../shared/toolViews";

export type TabConnection = ReturnType<typeof createTabConnection>;

const reconnectMs = 500;

export const createTabConnection = (
	tabId: number,
	onNewCapture: ( capture: StoredCapture ) => void = () => {}
) => {
	const [ status, setStatus ] = createSignal<TabStatus | null>( null );
	const [ selection, setSelection ] = createSignal<ElementProperties | null>( null );
	const [ capture, setCapture ] = createSignal<StoredCapture | null>( null );
	let port: chrome.runtime.Port | null = null;
	let isClosed = false;
	let isResyncing = false;
	const waiting: PanelCommand[] = [];

	const send = ( command: PanelCommand ) => {
		if ( !port ) {
			waiting.push( command );
			return;
		}
		try {
			port.postMessage( command );
		} catch {
			waiting.push( command );
		}
	};

	const receive = ( message: PanelMessage ) => {
		if ( message.kind === "status" ) setStatus( message.status );
		if ( message.kind === "selection" ) setSelection( message.selection );
		if ( message.kind === "component" ) {
			const isNew = message.capture && message.capture !== capture() && !isResyncing;
			if ( isNew && message.capture ) onNewCapture( message.capture );
			isResyncing = false;
			setCapture( message.capture );
		}
	};

	const connect = ( isReconnect: boolean ) => {
		if ( isClosed ) return;
		const opened = chrome.runtime.connect( { name: panelPortName } );
		port = opened;
		isResyncing = isReconnect;
		opened.onMessage.addListener( receive );
		opened.onDisconnect.addListener( () => {
			if ( port === opened ) port = null;
			setTimeout( () => connect( true ), reconnectMs );
		} );
		opened.postMessage( { kind: "watch", tabId } satisfies PanelCommand );
		waiting.splice( 0 ).forEach( send );
	};

	connect( false );
	onCleanup( () => {
		isClosed = true;
		port?.disconnect();
	} );

	return {
		tabId,
		status,
		selection,
		capture,
		showLayer: () => void sendRequest( { type: "showLayer", tabId } ),
		previewTree: ( node: NodeRef | null ) => send( { kind: "previewTree", tabId, node } ),
		selectNode: ( node: NodeRef ) => send( { kind: "selectNode", tabId, node } ),
		treeChildren: ( node: NodeRef, start: number, count: number ) =>
			sendRequest( { type: "treeChildren", tabId, node, start, count } ),
		forceState: ( state: ComponentState ) => send( { kind: "forceState", tabId, state } ),
		pausePage: ( paused: boolean, delaySeconds: number ) =>
			send( { kind: "pausePage", tabId, paused, delaySeconds } ),
		tool: ( tool: ToolToggle ) => send( { kind: "tool", tabId, tool } ),
		mode: ( mode: PointerTool | null ) => send( { kind: "mode", tabId, mode } ),
		holdPassThrough: ( held: boolean ) => send( { kind: "holdPassThrough", tabId, held } ),
		motion: ( action: MotionAction ) => send( { kind: "motion", tabId, action } ),
		toolAction: ( view: ToolViewAction ) => send( { kind: "toolAction", tabId, view } ),
		setVariable: ( scope: VariableScope, name: string, value: string | null ) =>
			send( { kind: "setVariable", tabId, scope, name, value } ),
		keepOnReload: ( enabled: boolean ) => send( { kind: "keepOnReload", tabId, enabled } ),
		colorFormat: ( format: ColorFormat | null ) =>
			send( { kind: "colorFormat", tabId, format } ),
		reset: () => send( { kind: "reset", tabId } ),
		changes: () => sendRequest( { type: "changes", tabId } ),
		revertChanges: ( ids: string[] ) => send( { kind: "revertChanges", tabId, ids } )
	};
};
