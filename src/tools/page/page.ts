import { placedBounds } from "../../core/frames/affine";
import { askFrame, withTimeout } from "../../core/frames/frameClient";
import { hitInFrame } from "../../core/frames/frameGeometry";
import type { FrameElement } from "../../core/frames/frames";
import { isFrameElement } from "../../core/frames/frames";
import { startPicking } from "../../core/input/picker";
import { drawBoxModel, drawElementHighlight, drawRectHighlight } from "../../core/overlay/elementHighlight";
import type { RevertibleChange } from "../../core/page/changeSources";
import { changeIf, pageWideChange } from "../../core/page/changeSources";
import { whenDocumentReady } from "../../core/page/documentReady";
import { outlineCss, outlineStyleName } from "../../core/styles/outlines";
import type { CreateTool, ToolCommand } from "../../core/tool";
import { isColorScheme } from "../../shared/color/colorScheme";
import type { FontUse, FramePageScan, ScannedNode } from "../../shared/frames/frameQueries";
import { maxScannedEntries } from "../../shared/frames/frameQueries";
import type { KnownFrame } from "../../shared/frames/frameTrees";
import { readShadowRootOpening, switchShadowRootOpening } from "../../shared/frames/shadowProtocol";
import { isRecord, restoredFrom } from "../../shared/persistenceProtocol";
import type { NodeRef } from "../../shared/properties";
import { sendRequest } from "../../shared/protocol";
import type { PageAction, PageEntry, PageListName, PageState, StackingReport, Vision } from "../../shared/toolViews";
import { visionLabels, visions } from "../../shared/toolViews";
import { isOneOf } from "../../shared/validate";
import { drawBaselineGrid } from "./grids";
import { createPageCssSwitch } from "./pageCss";
import type { ElementEntry } from "./pageScan";
import { findFonts, findLayers, findOverflowingElements } from "./pageScan";
import { mergeFontUses, mergeLayers } from "./pageScanMerge";
import { explainStacking, frameContextOf } from "./stacking";
import { createVisionLayer } from "./visionLayer";

const highlightLayer = "page-highlight";
const highlightWatch = "pageHighlight";
const frameScanTimeoutMs = 2000;
const frameJoinSettleMs = 300;
const baselineLayer = "page-baseline";

const defaultState = {
	outlined: false,
	cssDisabled: false,
	baselineVisible: false,
	baselineStep: 8
};

type ListedTarget = { element: Element } | { node: NodeRef; frameLabel: string };

type Listed = { label: string; zIndex: number; target: ListedTarget };

type FrameScan = { frame: KnownFrame; scan: FramePageScan };

type LocalScan = { layers: Listed[]; overflowing: Listed[]; fonts: FontUse[] };

const remoteListed = (
	{ frame }: FrameScan,
	{ id, label }: ScannedNode,
	zIndex = 0
): Listed => ( {
	label,
	zIndex,
	target: { node: { frame: frame.token, id }, frameLabel: frame.label }
} );

const localListed = ( entries: ElementEntry[] ): Listed[] =>
	entries.map( ( { element, label } ) => ( { label, zIndex: 0, target: { element } } ) );

const scanLocal = ( isHost: ( element: Element ) => boolean ): LocalScan => ( {
	layers: findLayers( isHost ).map( ( { element, label, zIndex } ) => ( {
		label,
		zIndex,
		target: { element }
	} ) ),
	overflowing: localListed( findOverflowingElements( isHost ) ),
	fonts: findFonts( isHost )
} );

const fontLine = ( { family, weights, uses, isLoaded }: FontUse ) =>
	`${family}  ${weights.join( ", " )}  ×${uses}${isLoaded ? "" : "  (not loaded)"}`;

export const createPage: CreateTool = (
	{ host, shadowRoot, overlay, shield, pageStyles, colorScheme, shareWithFrames, frames },
	savedState
) => {
	const savedVision: Vision = isRecord( savedState ) && isOneOf( visions, savedState.vision )
		? savedState.vision
		: "none";
	const state = { ...restoredFrom( savedState, defaultState ), vision: savedVision };
	const savedScheme = isRecord( savedState ) && isColorScheme( savedState.colorScheme )
		? savedState.colorScheme
		: null;
	const pageCss = createPageCssSwitch();
	const visionLayer = createVisionLayer( shadowRoot );
	const lists: Record<PageListName, Listed[]> = { layers: [], overflowing: [] };
	const isHost = ( element: Element ) => element === host;
	let frameScanRequest = 0;
	let frameScans: FrameScan[] = [];
	let frameJoinTimer: ReturnType<typeof setTimeout> | undefined;
	let fonts: string[] = [];
	let explanation: StackingReport | null = null;
	const isOurs = ( element: Element ) => element === host || element.getRootNode() === shadowRoot;
	let shadowRootsOpen = true;
	let highlighted: Element | null = null;
	let highlightedRemote: { node: NodeRef; label: string } | null = null;
	let hovered: Element | null = null;
	let stopPicking: (() => void) | null = null;
	void readShadowRootOpening().then( ( enabled ) => shadowRootsOpen = enabled );

	const drawHighlights = ( context: CanvasRenderingContext2D ) => {
		if ( hovered ) drawBoxModel( context, hovered );
		if ( highlighted?.isConnected ) drawElementHighlight( context, highlighted );
		const remote = highlightedRemote
			? frames.geometry.placedOf( highlightedRemote.node )
			: null;
		if ( remote && highlightedRemote ) {
			drawRectHighlight( context, placedBounds( remote ), highlightedRemote.label );
		}
	};

	const setOutlined = ( outlined: boolean ) => {
		state.outlined = outlined;
		shareWithFrames( { outlined } );
		if ( outlined ) pageStyles.setEverywhere( outlineStyleName, outlineCss );
		else pageStyles.remove( outlineStyleName );
	};

	const setCssDisabled = ( disabled: boolean ) => {
		state.cssDisabled = disabled;
		shareWithFrames( { cssDisabled: disabled } );
		if ( disabled ) pageCss.disable();
		else pageCss.enable();
	};

	const setShadowRootOpening = async ( enabled: boolean ) => {
		shadowRootsOpen = enabled;
		await sendRequest( { type: "setShadowRootOpening", enabled } );
		switchShadowRootOpening( enabled );
	};

	const setBaselineVisible = ( visible: boolean ) => {
		state.baselineVisible = visible;
		if ( visible ) {
			overlay.setLayer(
				baselineLayer,
				( context, viewport ) => drawBaselineGrid( context, viewport, state.baselineStep )
			);
		} else overlay.removeLayer( baselineLayer );
	};

	const setVision = ( vision: Vision ) => {
		state.vision = vision;
		visionLayer.set( vision );
	};

	const scanFrames = async (): Promise<FrameScan[]> => {
		const known = await frames.allFrames();
		const scans = await Promise.all(
			known.map( async ( frame ) => ( {
				frame,
				scan: await withTimeout(
					askFrame<"pageScan">( frame.token, { kind: "pageScan" } ),
					frameScanTimeoutMs
				)
			} ) )
		);
		return scans.flatMap( ( { frame, scan } ) => ( scan ? [ { frame, scan } ] : [] ) );
	};

	const publish = ( local: LocalScan, remote: FrameScan[] ) => {
		lists.layers = mergeLayers<Listed>( [
			local.layers,
			...remote.map( ( frameScan ) =>
				frameScan.scan.layers.map( ( layer ) =>
					remoteListed( frameScan, layer, layer.zIndex )
				)
			)
		], maxScannedEntries );
		lists.overflowing = [
			...local.overflowing,
			...remote.flatMap( ( frameScan ) =>
				frameScan.scan.overflowing.map( ( entry ) => remoteListed( frameScan, entry ) )
			)
		]
			.slice( 0, maxScannedEntries );
		fonts = mergeFontUses( [ local.fonts, ...remote.map( ( { scan: { fonts } } ) => fonts ) ] )
			.map( fontLine );
	};

	const scan = async ( { includesFrames }: { includesFrames: boolean } ) => {
		if ( includesFrames ) {
			const request = ++frameScanRequest;
			const remote = await scanFrames();
			if ( request !== frameScanRequest ) return;
			frameScans = remote;
		}
		publish( scanLocal( isHost ), frameScans );
	};

	const scanAfterFramesJoin = () => {
		clearTimeout( frameJoinTimer );
		frameJoinTimer = setTimeout(
			() => void scan( { includesFrames: true } ),
			frameJoinSettleMs
		);
	};

	const endPicking = () => {
		stopPicking?.();
		stopPicking = null;
		hovered = null;
		overlay.requestDraw();
	};

	const explainInFrame = async ( frame: FrameElement, x: number, y: number ) => {
		const target = await hitInFrame( frame, x, y );
		const report = target
			? await askFrame( target.hit.token, {
				kind: "explainStacking",
				selector: target.hit.selector
			} )
			: null;
		return report
			? { ...report, contexts: [ ...report.contexts, frameContextOf( frame ) ] }
			: null;
	};

	const explain = async ( element: Element, x: number, y: number ) => {
		const remote = isFrameElement( element ) ? await explainInFrame( element, x, y ) : null;
		explanation = remote ?? explainStacking( element, isOurs );
	};

	const beginPicking = () => {
		overlay.setLayer( highlightLayer, drawHighlights );
		stopPicking = startPicking( { host, shield }, {
			onHover: ( element ) => {
				hovered = element;
				overlay.requestDraw();
			},
			onPick: ( element, { x, y } ) => {
				if ( !element ) return;
				endPicking();
				void explain( element, x, y );
			}
		} );
	};

	const highlight = ( list: PageListName, index: number | null ) => {
		const target = index === null ? null : lists[list][index]?.target ?? null;
		highlighted = target && "element" in target ? target.element : null;
		const entry = index === null ? null : lists[list][index] ?? null;
		highlightedRemote = target && "node" in target && entry
			? { node: target.node, label: entry.label }
			: null;
		frames.geometry.watch( highlightWatch, highlightedRemote?.node ?? null );
		overlay.setLayer( highlightLayer, drawHighlights );
		overlay.requestDraw();
	};

	const reveal = async ( target: ListedTarget ) => {
		if ( "element" in target ) {
			target.element.scrollIntoView( { block: "center" } );
			return;
		}
		if ( !target.node.frame ) return;
		await askFrame( target.node.frame, { kind: "revealNode", id: target.node.id } );
		const placement = await frames.placementOf( target.node.frame );
		placement?.frame.scrollIntoView( { block: "nearest" } );
	};

	const run = ( action: PageAction ) => {
		if ( action.kind === "outlined" ) setOutlined( action.value );
		if ( action.kind === "cssDisabled" ) setCssDisabled( action.value );
		if ( action.kind === "shadowRootsOpen" ) void setShadowRootOpening( action.value );
		if ( action.kind === "baselineVisible" ) setBaselineVisible( action.value );
		if ( action.kind === "colorScheme" ) colorScheme.set( action.value );
		if ( action.kind === "vision" ) setVision( action.value );
		if ( action.kind === "baselineStep" ) {
			state.baselineStep = Math.max( action.value, 2 );
			overlay.requestDraw();
		}
		if ( action.kind === "rescan" ) void scan( { includesFrames: true } );
		if ( action.kind === "pickStacking" ) {
			if ( stopPicking ) endPicking();
			else beginPicking();
		}
		if ( action.kind === "highlight" ) highlight( action.list, action.index );
		if ( action.kind === "reveal" ) {
			const target = lists[action.list][action.index]?.target;
			if ( target ) void reveal( target );
		}
	};

	const label = ( { label: text, target }: Listed, index: number ): PageEntry => ( {
		label: text,
		index,
		frame: "frameLabel" in target ? target.frameLabel : null
	} );

	const changes = (): RevertibleChange[] => [
		...changeIf(
			state.outlined,
			() => pageWideChange( "outline", "Outlines", "Every element" ),
			() => setOutlined( false )
		),
		...changeIf(
			state.cssDisabled,
			() => pageWideChange( "pageCss", "Page CSS", "Off" ),
			() => setCssDisabled( false )
		),
		...changeIf(
			state.baselineVisible,
			() => pageWideChange( "baseline", "Baseline grid", `Every ${state.baselineStep}px` ),
			() => setBaselineVisible( false )
		),
		...changeIf(
			state.vision !== "none",
			() => pageWideChange( "vision", "Vision", visionLabels[state.vision] ),
			() => setVision( "none" )
		)
	];

	const reset = () => {
		setOutlined( false );
		setCssDisabled( false );
		setBaselineVisible( false );
		colorScheme.set( null );
		setVision( "none" );
		explanation = null;
	};

	if ( state.outlined ) setOutlined( true );
	if ( state.cssDisabled ) void whenDocumentReady().then( () => setCssDisabled( true ) );
	if ( state.baselineVisible ) setBaselineVisible( true );
	setVision( state.vision );
	if ( savedScheme ) void whenDocumentReady().then( () => colorScheme.set( savedScheme ) );
	void whenDocumentReady().then( () => scan( { includesFrames: false } ) );
	window.addEventListener(
		"resize",
		() => void scan( { includesFrames: frameScans.length > 0 } )
	);

	return {
		reset,
		changes,
		saveState: () => ( { ...state, colorScheme: colorScheme.forced() } ),
		state: (): PageState => ( {
			...state,
			shadowRootsOpen,
			colorScheme: colorScheme.forced(),
			layers: lists.layers.map( label ),
			overflowing: lists.overflowing.map( label ),
			fonts,
			explanation,
			isPicking: stopPicking !== null
		} ),
		handleCommand: ( command: ToolCommand ) => {
			if ( command.type === "runtime:toolAction" && command.view.tool === "Page" ) {
				run( command.view.action );
			}
			if ( command.type === "runtime:frameJoined" ) scanAfterFramesJoin();
		}
	};
};
