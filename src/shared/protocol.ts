import type { ComponentCapture, ComponentState, FetchedAsset } from "./capture/components";
import type { CapturedDocument, PageCapture, PageCaptureOptions, PageCaptureResult } from "./capture/pageCapture";
import type { ScreenCapture } from "./capture/screens";
import type { StoredCapture } from "./capture/storedCapture";
import type { PageChange } from "./changes";
import type { ColorDescription, Rgb } from "./color/colorProtocol";
import type { ColorScan } from "./color/colorScan";
import type { PixelEdges, PixelShot } from "./color/pixels";
import type { AnyFrameQuery, FrameCommand } from "./frames/frameQueries";
import type { ForwardedKey, FrameBoxUpdate, FrameCaptured, FrameHit, FrameHitAnswer, FrameSnap, FrameState, KeyPhase } from "./frames/frames";
import type { LayerState, PointerTool, ToolToggle } from "./layer";
import type { MotionAction, MotionSnapshot } from "./motion/motion";
import type { TracedCall } from "./motion/motionSources";
import type { FrameRecordingPart, RecordingPart } from "./motion/recording";
import type { ClaimedState, ToolStates } from "./persistenceProtocol";
import type { ColorFormat } from "./preferences";
import type { ProfileData } from "./profile";
import type { ElementProperties, NodeRef, TreeList } from "./properties";
import type { CookieOperation, SiteDataOperation } from "./siteData";
import type { PageTokens } from "./tokens/tokens";
import type { ToolViewAction, ToolViewName } from "./toolViews";
import type { UserScriptOperation, UserScriptsState } from "./userScripts";

export type TabStatus = {
	tabId: number;
	url: string;
	hostname: string;
	scriptable: boolean;
	siteAccess: boolean;
	layerActive: boolean;
	layerError: string | null;
	keepsChanges: boolean;
	layer: LayerState | null;
};

type Exchange<Request, Response> = { request: Request; response: Response };

export type Requests = {
	describeColors: Exchange<{ colors: Rgb[] }, ColorDescription[]>;
	savePage: Exchange<
		{ page: PageCapture; label: string; attachesProfile: boolean },
		PageCaptureResult
	>;
	capturePage: Exchange<{
		tabId: number;
		label: string;
		attachesProfile: boolean;
		options: PageCaptureOptions;
	}, PageCaptureResult | null>;
	frameCapturePage: Exchange<
		{ token: string; options: PageCaptureOptions },
		CapturedDocument | null
	>;
	frameRecordingPart: Exchange<{ token: string; part: number }, FrameRecordingPart | null>;
	openLibrary: Exchange<{}, boolean>;
	installTimeScale: Exchange<{}, boolean>;
	setShadowRootOpening: Exchange<{ enabled: boolean }, boolean>;
	persistState: Exchange<{ toolStates: ToolStates; documentStartTime: number }, boolean>;
	forgetState: Exchange<{}, boolean>;
	claimState: Exchange<{ documentStartTime: number }, ClaimedState | null>;
	topFrameLoaded: Exchange<{ documentStartTime: number }, boolean>;
	frameHitTest: Exchange<{ token: string; x: number; y: number }, FrameHit | null>;
	layerChanged: Exchange<{ active: boolean }, boolean>;
	layerFailed: Exchange<{ reason: string }, boolean>;
	selectionChanged: Exchange<{ selection: ElementProperties | null }, boolean>;
	frameQuery: Exchange<{ token: string; query: AnyFrameQuery }, unknown>;
	frameCommand: Exchange<{ command: FrameCommand }, boolean>;
	frameElementPicked: Exchange<{ id: number }, boolean>;
	expectElementsPick: Exchange<{ tabId: number }, boolean>;
	frameUrls: Exchange<{ tabId: number }, string[]>;
	frameUrl: Exchange<{ tabId: number; token: string }, string | null>;
	setRootVariable: Exchange<
		{ tabId: number; frame: string | null; name: string; value: string | null },
		boolean
	>;
	frameCapture: Exchange<{ token: string; selector: string }, FrameCaptured | null>;
	frameSnapTargets: Exchange<
		{ token: string; points: { x: number; y: number }[]; extended: boolean },
		FrameSnap | null
	>;
	frameBoxes: Exchange<FrameBoxUpdate, boolean>;
	frameJoin: Exchange<{ hasAgent: boolean; token: string; scriptable: boolean }, boolean>;
	frameAgentReady: Exchange<{}, FrameState | null>;
	frameStateChanged: Exchange<{ state: FrameState }, boolean>;
	frameKey: Exchange<ForwardedKeyPress, boolean>;
	setPrematureInjection: Exchange<{ enabled: boolean }, boolean>;
	expectGrant: Exchange<{ reload: boolean }, boolean>;
	devtoolsNavigated: Exchange<{ tabId: number }, boolean>;
	devtoolsMayEvaluate: Exchange<{ tabId: number }, boolean>;
	injectNewFrames: Exchange<{}, boolean>;
	scanTokens: Exchange<{ tabId: number }, PageTokens | null>;
	scanColors: Exchange<{ tabId: number; countsOpacity: boolean }, ColorScan | null>;
	showTokenUsage: Exchange<{ tabId: number; names: string[] }, number>;
	componentCaptured: Exchange<{ capture: ComponentCapture }, boolean>;
	fetchAssets: Exchange<{ urls: string[] }, FetchedAsset[]>;
	fetchSource: Exchange<{ url: string }, string | null>;
	treeChildren: Exchange<
		{ tabId: number; node: NodeRef; start: number; count: number },
		TreeList | null
	>;
	motionTrace: Exchange<{ action: "start" | "stop" }, TracedCall[]>;
	capturePixels: Exchange<{}, PixelShot | null>;
	pixelEdges: Exchange<{}, PixelEdges | null>;
	motionSnapshot: Exchange<{ tabId: number; scope: "page" | "selection" }, MotionSnapshot | null>;
	layerStateChanged: Exchange<{ state: LayerState }, boolean>;
	toolState: Exchange<{ tabId: number; tool: ToolViewName }, unknown>;
	captureScreen: Exchange<{ tabId: number }, ScreenCapture | null>;
	siteData: Exchange<{ tabId: number; operation: SiteDataOperation }, unknown>;
	cookies: Exchange<{ tabId: number; operation: CookieOperation }, unknown>;
	resetSite: Exchange<{ tabId: number }, boolean>;
	userScripts: Exchange<{ operation: UserScriptOperation }, UserScriptsState | null>;
	profileStart: Exchange<{ tabId: number }, boolean>;
	profileStop: Exchange<{ tabId: number; label: string }, ProfileData | null>;
	sweepArchive: Exchange<{}, number>;
	showLayer: Exchange<{ tabId: number }, boolean>;
	recordingPart: Exchange<{ tabId: number; part: number }, RecordingPart | null>;
	changes: Exchange<{ tabId: number }, PageChange[] | null>;
};

export type RequestType = keyof Requests;

export type RequestOf<Type extends RequestType> = { type: Type } & Requests[Type]["request"];

export type ResponseOf<Type extends RequestType> = Requests[Type]["response"];

export type AnyRequest = { [Type in RequestType]: RequestOf<Type> }[RequestType];

const sendAttempts = 2;
const notDelivered = /Could not establish connection|Receiving end does not exist/;

const wasNotDelivered = ( error: unknown ) =>
	error instanceof Error && notDelivered.test( error.message );

export const sendRequest = async <Type extends RequestType>(
	request: RequestOf<Type>
): Promise<ResponseOf<Type> | null> => {
	for ( let attempt = 1; attempt <= sendAttempts; attempt++ ) {
		try {
			return await chrome.runtime.sendMessage( request ) ?? null;
		} catch ( error ) {
			if ( attempt === sendAttempts || !wasNotDelivered( error ) ) return null;
		}
	}
	return null;
};

export type ForwardedKeyPress = { key: ForwardedKey; phase: KeyPhase; shiftKey: boolean };

export type FrameRequests = {
	"frame:hitTest": Exchange<{ token: string; x: number; y: number }, FrameHitAnswer | null>;
	"frame:query": Exchange<{ token: string; query: AnyFrameQuery }, unknown>;
	"frame:command": Exchange<{ command: FrameCommand }, null>;
	"frame:state": Exchange<{ state: FrameState }, null>;
	"frame:capture": Exchange<{ token: string; selector: string }, FrameCaptured | null>;
	"frame:capturePage": Exchange<
		{ token: string; options: PageCaptureOptions },
		CapturedDocument | null
	>;
	"frame:recordingPart": Exchange<{ token: string; part: number }, FrameRecordingPart | null>;
	"frame:snapTargets": Exchange<
		{ token: string; points: { x: number; y: number }[]; extended: boolean },
		FrameSnap | null
	>;
};

export type FrameRequestType = keyof FrameRequests;

export type FrameResponseOf<Type extends FrameRequestType> = FrameRequests[Type]["response"];

export type FrameRequestOf<Type extends FrameRequestType> =
	& { type: Type }
	& FrameRequests[Type]["request"];

export type AnyFrameRequest = {
	[Type in FrameRequestType]: FrameRequestOf<Type>;
}[FrameRequestType];

export type PanelMessage = { kind: "status"; status: TabStatus | null } | {
	kind: "selection";
	selection: ElementProperties | null;
} | { kind: "component"; capture: StoredCapture | null };

export type PanelCommand =
	| { kind: "watch"; tabId: number }
	| { kind: "toolAction"; tabId: number; view: ToolViewAction }
	| {
		kind: "setVariable";
		tabId: number;
		scope: VariableScope;
		name: string;
		value: string | null;
	}
	| { kind: "previewTree"; tabId: number; node: NodeRef | null }
	| { kind: "selectNode"; tabId: number; node: NodeRef }
	| { kind: "keepOnReload"; tabId: number; enabled: boolean }
	| { kind: "colorFormat"; tabId: number; format: ColorFormat | null }
	| { kind: "reset"; tabId: number }
	| { kind: "tool"; tabId: number; tool: ToolToggle }
	| { kind: "mode"; tabId: number; mode: PointerTool | null }
	| { kind: "holdPassThrough"; tabId: number; held: boolean }
	| { kind: "forceState"; tabId: number; state: ComponentState }
	| { kind: "pausePage"; tabId: number; paused: boolean; delaySeconds: number }
	| { kind: "motion"; tabId: number; action: MotionAction }
	| { kind: "revertChanges"; tabId: number; ids: string[] };

export type VariableScope = "element" | "root";

export type RuntimeCommand =
	| { type: "runtime:forceState"; state: ComponentState }
	| { type: "runtime:pausePage"; paused: boolean; delaySeconds: number }
	| { type: "runtime:motion"; action: MotionAction }
	| { type: "runtime:tool"; tool: ToolToggle }
	| { type: "runtime:mode"; mode: PointerTool | null }
	| { type: "runtime:holdPassThrough"; held: boolean }
	| { type: "runtime:toolAction"; view: ToolViewAction }
	| { type: "runtime:setVariable"; scope: VariableScope; name: string; value: string | null }
	| { type: "runtime:previewTree"; node: NodeRef | null }
	| { type: "runtime:selectNode"; node: NodeRef }
	| { type: "runtime:elementsPicked"; node: NodeRef }
	| { type: "runtime:keepOnReload"; enabled: boolean }
	| { type: "runtime:colorFormat"; format: ColorFormat | null }
	| ({ type: "runtime:frameBoxes"; token: string } & FrameBoxUpdate)
	| { type: "runtime:frameJoined" }
	| { type: "runtime:setRootVariable"; frame: string | null; name: string; value: string | null }
	| { type: "runtime:reset" }
	| { type: "runtime:revertChanges"; ids: string[] }
	| { type: "runtime:hide" }
	| ({ type: "runtime:key" } & ForwardedKeyPress);

export type RuntimeQueries = {
	"runtime:scanTokens": Exchange<{}, PageTokens>;
	"runtime:scanColors": Exchange<{ countsOpacity: boolean }, ColorScan>;
	"runtime:showTokenUsage": Exchange<{ names: string[] }, number>;
	"runtime:motionSnapshot": Exchange<{ scope: "page" | "selection" }, MotionSnapshot>;
	"runtime:toolState": Exchange<{ tool: ToolViewName }, unknown>;
	"runtime:captureScreen": Exchange<{}, ScreenCapture | null>;
	"runtime:isShown": Exchange<{}, boolean>;
	"runtime:recordingPart": Exchange<{ part: number }, RecordingPart | null>;
	"runtime:changes": Exchange<{}, PageChange[]>;
	"runtime:capturePage": Exchange<
		{ label: string; attachesProfile: boolean; options: PageCaptureOptions },
		PageCaptureResult
	>;
	"runtime:treeChildren": Exchange<
		{ node: NodeRef; start: number; count: number },
		TreeList | null
	>;
};

export type RuntimeQueryType = keyof RuntimeQueries;

export type RuntimeQueryOf<Type extends RuntimeQueryType> =
	& { type: Type }
	& RuntimeQueries[Type]["request"];

export type AnyRuntimeQuery = {
	[Type in RuntimeQueryType]: RuntimeQueryOf<Type>;
}[RuntimeQueryType];

export const panelPortName = "sidePanel";
