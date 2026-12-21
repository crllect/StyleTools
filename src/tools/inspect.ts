import { isLiveSource } from "../core/color/liveSample";
import { createPixelSurfaces, isPixelSurface } from "../core/color/pixelSurfaces";
import type { BoxModel } from "../core/elements/boxModel";
import { boxModelOf, drawBoxModelOf } from "../core/elements/boxModel";
import type { DistanceTarget } from "../core/elements/distances";
import { drawDistances } from "../core/elements/distances";
import { anchorOf, findByAnchor } from "../core/elements/elementAnchor";
import { createElementVariables } from "../core/elements/elementVariables";
import { pixelTargetAt } from "../core/elements/pixelTarget";
import { describeElement, friendlyNameOf } from "../core/elements/properties";
import { tokenNamesOf } from "../core/elements/tokenNames";
import type { BoxQuads } from "../core/elements/transforms";
import { boundsOfQuad, boxQuadsOf, traceQuad, untransformedBoxOf } from "../core/elements/transforms";
import { roundTo } from "../core/elements/units";
import type { PlacedBox } from "../core/frames/affine";
import { placeBox, placedBounds } from "../core/frames/affine";
import { frameChanges } from "../core/frames/frameChanges";
import type { FramePlacement } from "../core/frames/frameClient";
import { askFrame, commandFrames } from "../core/frames/frameClient";
import { createFrameEdits } from "../core/frames/frameEdits";
import { createRemoteHover, hitInFrame, placementMatrixOf, remotePlacementOf, toFramePoint } from "../core/frames/frameGeometry";
import type { FrameElement, RemoteTarget } from "../core/frames/frames";
import { frameTokenOf, isFrameElement } from "../core/frames/frames";
import { describeRemote, reportSelection } from "../core/frames/selection";
import { containingShadowRoot, hostChainOf } from "../core/frames/shadowRoots";
import { capturePageKeys } from "../core/input/pageInput";
import { startPicking } from "../core/input/picker";
import type { RemoteStack } from "../core/input/stackPicker";
import { createStackPicker } from "../core/input/stackPicker";
import type { KeyPress } from "../core/input/walk";
import { directionOf, relativeOf } from "../core/input/walk";
import type { Point, Rect } from "../core/overlay/geometry";
import { drawLabel, overlayColors } from "../core/overlay/overlayDrawing";
import { shortNameOf } from "../core/selectors/selector";
import type { CreateTool, ToolCommand } from "../core/tool";
import type { ComponentState } from "../shared/capture/components";
import type { ElementAnchor } from "../shared/elementAnchor";
import type { NodeSource, VariableTarget } from "../shared/frames/frameQueries";
import type { FrameDescription, FrameMove } from "../shared/frames/frames";
import type { ElementProperties, NodeRef } from "../shared/properties";
import type { VariableScope } from "../shared/protocol";
import { snapDistance } from "./ruler/snapping";

type Outline = { box: BoxModel; label: string; quads: BoxQuads | null };

type RemoteSelection = FramePlacement & { token: string; id: number; label: string; box: BoxModel };

type RemotePreview = FramePlacement & { node: NodeRef; label: string; box: BoxModel };

type RemoteDescribe = { state?: ComponentState | null; waitsForVariables?: boolean };

const selectionWatch = "selection";
const previewWatch = "preview";
const layerName = "inspect";
const previewLayerName = "inspectPreview";
const selectionLineWidth = 2;
const labelGap = 12;
const pixelMaxAgeMs = 5000;
const frameRestoreDelayMs = 400;

const isSameRect = ( first: Rect, second: Rect ) =>
	first.left === second.left
	&& first.top === second.top
	&& first.width === second.width
	&& first.height === second.height;

const drawSelection = (
	context: CanvasRenderingContext2D,
	{ box: { border }, label, quads }: Outline
) => {
	context.strokeStyle = overlayColors.accent;
	context.lineWidth = selectionLineWidth;
	const bottom = quads
		? Math.max( ...quads.border.map( ( corner ) => corner.y ) )
		: border.top + border.height;
	const center = quads
		? quads.border.reduce( ( sum, corner ) => sum + corner.x, 0 ) / 4
		: border.left + border.width / 2;
	if ( quads ) {
		context.beginPath();
		traceQuad( context, quads.border );
		context.stroke();
	} else context.strokeRect( border.left, border.top, border.width, border.height );
	drawLabel(
		context,
		`${label}  ${roundTo( border.width, 1 )} × ${roundTo( border.height, 1 )}`,
		center,
		bottom + labelGap,
		overlayColors.accent
	);
};

const visualTargetOf = ( { box, quads }: Outline ): DistanceTarget => ( {
	rect: quads ? boundsOfQuad( quads.border ) : box.border,
	quad: quads?.border ?? null
} );

const rootsAbove = ( element: Element ): Node[] => [
	document,
	...[ element, ...hostChainOf( element ) ].flatMap( ( node ) =>
		containingShadowRoot( node ) ?? []
	)
];

const fallbackPlacement = ( placement: FramePlacement, box: BoxModel ): PlacedBox =>
	placeBox( placementMatrixOf( placement ), box, null );

const outlineOf = ( element: Element ): Outline => {
	const quads = boxQuadsOf( element );
	return {
		box: quads ? untransformedBoxOf( element ) ?? boxModelOf( element ) : boxModelOf( element ),
		label: shortNameOf( element ),
		quads
	};
};

export const createInspect: CreateTool = (
	{ host, shadowRoot, overlay, shield, heldKeys, pins, pixels, variableEdits, tree, frames },
	savedState
) => {
	const pixelSurfaces = createPixelSurfaces( host, pixels );
	let hoverPoint: Point | null = null;
	let hovered: Element | null = null;
	let previewed: Element | null = null;
	let selected: Element | null = null;
	let hoveredRemote: RemoteTarget | null = null;
	let selectedRemote: RemoteSelection | null = null;
	let selectedRemoteProperties: ElementProperties | null = null;
	let previewedRemote: RemotePreview | null = null;
	let remoteRequest = 0;
	let previewRequest = 0;
	let restoreTimer: ReturnType<typeof setTimeout> | null = null;
	const frameEdits = createFrameEdits( frames, savedState );
	let selectedAnchor: ElementAnchor | null = null;
	const variables = createElementVariables( variableEdits.has );
	let stopPicking: (() => void) | null = null;
	let releaseKeys = () => {};
	let releaseHeldKeys = () => {};

	const remoteHover = createRemoteHover( ( target ) => {
		hoveredRemote = target;
		overlay.requestDraw();
	} );
	frames.geometry.onChange( () => {
		if ( hoveredRemote && hoverPoint ) {
			remoteHover.track( hoveredRemote.frame, hoverPoint.x, hoverPoint.y );
		}
		overlay.requestDraw();
	} );
	const showSelection = () => overlay.requestDraw();

	const report = ( isFollowed = false ) => {
		if ( selectedRemote ) {
			reportSelection( selectedRemoteProperties );
			return;
		}
		const element = selected;
		if ( !element ) {
			reportSelection( null );
			return;
		}
		const describe = (): ElementProperties => ( {
			...describeElement( element ),
			tree: tree.treeOf( element ),
			forcedState: pins.stateOf( element ),
			variables: variables.of( element ),
			tokenNames: tokenNamesOf( element, variables.cascade() ),
			isFollowed
		} );
		reportSelection( describe() );
		if ( !variables.isReady() ) {
			void variables.prepare().then( () => {
				if ( selected === element ) reportSelection( describe() );
			} );
		}
	};

	const selectionWatcher = new MutationObserver( () => {
		if ( !selected || selected.isConnected || !host.isConnected ) return;
		followDisconnectedSelection();
		showSelection();
	} );

	const watchSelection = () => {
		selectionWatcher.disconnect();
		if ( !selected ) return;
		rootsAbove( selected ).forEach( ( root ) =>
			selectionWatcher.observe( root, { childList: true, subtree: true } )
		);
	};

	const selectElement = ( element: Element | null ) => {
		remoteRequest++;
		selected = element === host ? selected : element;
		selectedAnchor = selected ? anchorOf( selected ) : null;
		watchSelection();
		selectedRemote = null;
		selectedRemoteProperties = null;
		frames.geometry.watch( selectionWatch, null );
		showSelection();
		report();
	};

	const forgetNavigatedFrame = ( { currentTarget }: Event ) => {
		if ( selectedRemote?.frame === currentTarget ) selectElement( null );
	};

	const showRemote = async (
		token: string,
		{ properties, box }: FrameDescription,
		placement: FramePlacement,
		request: number
	) => {
		const tree = await frames.joinTree( token, properties.tree );
		if ( request !== remoteRequest ) return;
		selected = null;
		selectedAnchor = null;
		watchSelection();
		selectedRemote = {
			...placement,
			token,
			id: properties.tree.selected.id,
			label: properties.shortName,
			box
		};
		selectedRemoteProperties = { ...properties, tree };
		frames.geometry.watch( selectionWatch, { frame: token, id: selectedRemote.id } );
		placement.frame.addEventListener( "load", forgetNavigatedFrame, { once: true } );
		showSelection();
		report();
		if ( !properties.variables ) void refreshRemote( true );
	};

	const describeInFrame = async (
		token: string,
		source: NodeSource,
		move: FrameMove,
		placementOf: ( description: FrameDescription ) => Promise<FramePlacement | null>,
		options: RemoteDescribe = {}
	) => {
		const request = ++remoteRequest;
		const description = await describeRemote( token, source, move, options );
		if ( !description || request !== remoteRequest ) return;
		const path = frames.framePathOf( token );
		if ( path.length > 0 ) description.properties.framePath = path;
		const placement = await placementOf( description );
		if ( placement && request === remoteRequest ) {
			await showRemote( token, description, placement, request );
		}
	};

	const pickRemote = ( { frame, hit }: RemoteTarget ) =>
		describeInFrame(
			hit.token,
			{ selector: hit.selector },
			{ kind: "up", levels: 0 },
			async ( { box } ) => ( {
				frame,
				offset: {
					x: hit.box.border.left - box.border.left,
					y: hit.box.border.top - box.border.top
				}
			} )
		);

	const moveRemote = (
		remote: RemoteSelection,
		move: FrameMove,
		options: RemoteDescribe = {}
	) => describeInFrame(
		remote.token,
		{ id: remote.id },
		move,
		async () => ( { frame: remote.frame, offset: remote.offset } ),
		options
	);

	const refreshRemote = async ( waitsForVariables = false ) => {
		if ( selectedRemote ) {
			await moveRemote( selectedRemote, { kind: "up", levels: 0 }, { waitsForVariables } );
		}
	};

	const selectRemoteNode = ( token: string, source: NodeSource ) => {
		const current = selectedRemote?.token === token ? selectedRemote : null;
		return describeInFrame(
			token,
			source,
			{ kind: "up", levels: 0 },
			async () => current ?? await frames.placementOf( token )
		);
	};

	const selectNode = ( node: NodeRef ) => {
		preview( null );
		if ( node.frame === null ) {
			const element = tree.elementOf( node.id );
			if ( element ) selectElement( element );
			return;
		}
		void selectRemoteNode( node.frame, { id: node.id } );
	};

	const setRemoteVariable = async (
		token: string,
		target: VariableTarget,
		name: string,
		value: string | null
	) => {
		await askFrame( token, { kind: "setVariable", target, name, value } );
		await frameEdits.record( token );
		if ( selectedRemote?.token === token ) await refreshRemote();
	};

	const setVariable = ( scope: VariableScope, name: string, value: string | null ) => {
		if ( selectedRemote ) {
			const target = scope === "root" ? "root" : selectedRemote.id;
			void setRemoteVariable( selectedRemote.token, target, name, value );
			return;
		}
		const target = scope === "element" ? selected : "root";
		if ( !target ) return;
		if ( value === null ) variableEdits.remove( target, name );
		else variableEdits.set( target, name, value );
		report();
	};

	const setRootVariable = ( frame: string | null, name: string, value: string | null ) => {
		if ( frame ) {
			void setRemoteVariable( frame, "root", name, value );
			return;
		}
		if ( value === null ) variableEdits.remove( "root", name );
		else variableEdits.set( "root", name, value );
		if ( selectedRemote ) void refreshRemote();
		else report();
	};

	const restoreFrameEdits = () => {
		if ( restoreTimer !== null ) clearTimeout( restoreTimer );
		restoreTimer = setTimeout( () => {
			restoreTimer = null;
			void frameEdits.restore();
		}, frameRestoreDelayMs );
	};

	const pick = async ( element: Element, { x, y }: { x: number; y: number } ) => {
		const target = isFrameElement( element ) ? await hitInFrame( element, x, y ) : null;
		if ( target ) await pickRemote( target );
		else selectElement( element );
	};

	const remoteStack = async (
		frame: FrameElement,
		point: Point
	): Promise<RemoteStack | null> => {
		const token = frameTokenOf( frame );
		const inFrame = token ? toFramePoint( frame, point ) : null;
		if ( !token || !inFrame ) return null;
		const entries = await askFrame( token, { kind: "stackAt", ...inFrame } );
		return entries ? { token, entries } : null;
	};

	const stackPicker = createStackPicker( {
		host,
		onPreview: ( choice ) => {
			hovered = choice?.element ?? null;
			if ( choice?.node ) previewNode( choice.node );
			else if ( previewedRemote ) preview( null );
			overlay.requestDraw();
		},
		onPick: ( choice ) => {
			if ( choice.node ) selectNode( choice.node );
			else selectElement( choice.element );
		},
		remoteStack
	} );

	const endPicking = () => {
		stackPicker.hide();
		stopPicking?.();
		stopPicking = null;
		hovered = null;
		hoverPoint = null;
		remoteHover.clear();
		overlay.requestDraw();
	};

	const beginPicking = () => {
		endPicking();
		stopPicking = startPicking( { host, shield }, {
			onHover: ( element, point ) => {
				hoverPoint = point;
				const previous = hovered;
				if ( !stackPicker.isOpen() ) hovered = element;
				stackPicker.track( point );
				if ( isFrameElement( element ) && frameTokenOf( element ) ) {
					remoteHover.track(
						element,
						point.x,
						point.y
					);
				} else if ( hoveredRemote ) remoteHover.clear();
				if ( hovered !== previous ) readPixelsUnderPointer();
				overlay.requestDraw();
			},
			onPick: ( element, point ) => {
				stackPicker.hide();
				if ( element ) void pick( element, point );
				else selectElement( null );
			},
			onLeave: () => {
				stackPicker.cancelDwell();
				if ( stackPicker.isOpen() ) return;
				hovered = null;
				hoverPoint = null;
				remoteHover.clear();
				overlay.requestDraw();
			}
		} );
	};

	const handleKey = ( keyPress: KeyPress ) => {
		const direction = directionOf( keyPress );
		if ( !direction || ( !selected && !selectedRemote ) ) return false;
		if ( selectedRemote ) {
			void moveRemote( selectedRemote, { kind: "walk", direction } );
			return true;
		}
		const relative = selected ? relativeOf( selected, direction ) : null;
		if ( relative && relative !== host ) {
			selectElement( relative );
			relative.scrollIntoView( { block: "nearest", inline: "nearest" } );
		}
		return true;
	};

	const remoteOutline = (
		remote: FramePlacement & { box: BoxModel; label: string },
		node: NodeRef
	): Outline | null => {
		if ( !remote.frame.isConnected ) return null;
		const placed = frames.geometry.placedOf( node ) ?? fallbackPlacement( remote, remote.box );
		return { ...placed, label: remote.label };
	};

	const selectionOutline = (): Outline | null => {
		if ( selectedRemote ) {
			return remoteOutline( selectedRemote, {
				frame: selectedRemote.token,
				id: selectedRemote.id
			} );
		}
		return selected ? outlineOf( selected ) : null;
	};

	const hoverOutline = (): Outline | null => {
		if ( hoveredRemote && hovered === hoveredRemote.frame ) {
			return { ...remotePlacementOf( hoveredRemote ), label: hoveredRemote.hit.label };
		}
		return hovered ? outlineOf( hovered ) : null;
	};

	const followDisconnectedSelection = () => {
		selected = selectedAnchor ? findByAnchor( selectedAnchor ) : null;
		selectedAnchor = selected ? anchorOf( selected ) : null;
		watchSelection();
		report( true );
	};

	const pixelTarget = () => {
		if ( !hoverPoint || isFrameElement( hovered ) ) return null;
		const [ edges ] = pixelSurfaces.edgesNear( [ hoverPoint ], snapDistance );
		return edges ? pixelTargetAt( edges, hoverPoint, snapDistance ) : null;
	};

	const distanceTo = ( hover: Outline | null ) => {
		const edge = pixelTarget();
		if ( edge ) return { to: edge, color: overlayColors.pixels };
		return hover ? { to: visualTargetOf( hover ), color: overlayColors.distance } : null;
	};

	const drawLayer = ( context: CanvasRenderingContext2D ) => {
		if ( selected && !selected.isConnected ) followDisconnectedSelection();
		const selection = selectionOutline();
		const hover = hoverOutline();
		const from = selection ? visualTargetOf( selection ) : null;
		const distance = from && heldKeys.isHeld( "Alt" ) ? distanceTo( hover ) : null;
		if ( from && distance && !isSameRect( from.rect, distance.to.rect ) ) {
			drawDistances( context, from, distance.to, distance.color );
			return;
		}
		if ( hover ) drawBoxModelOf( context, hover.box, hover.label, hover.quads );
		if ( selection ) drawSelection( context, selection );
	};

	const readPixelsUnderPointer = () => {
		if ( !heldKeys.isHeld( "Alt" ) || isFrameElement( hovered ) ) return;
		if ( !isPixelSurface( hovered ) || isLiveSource( hovered ) ) return;
		void pixels.ensure( pixelMaxAgeMs ).then( overlay.requestDraw );
	};

	const pointer = {
		show: () => {
			releaseHeldKeys = heldKeys.onChange( () => {
				readPixelsUnderPointer();
				overlay.requestDraw();
			} );
			overlay.setLayer( layerName, drawLayer );
		},
		hide: () => {
			releaseHeldKeys();
			overlay.removeLayer( layerName );
		},
		take: () => {
			if ( !stackPicker.element.isConnected ) shadowRoot.append( stackPicker.element );
			releaseKeys = capturePageKeys( { host, shadowRoot }, handleKey );
			beginPicking();
		},
		release: () => {
			endPicking();
			releaseKeys();
		}
	};

	const forceState = async ( state: ComponentState ) => {
		if ( selectedRemote ) {
			await moveRemote( selectedRemote, { kind: "up", levels: 0 }, { state } );
			return;
		}
		if ( !selected ) return;
		await pins.pin( selected, state );
		showSelection();
		report();
	};

	const handleCommand = ( command: ToolCommand ) => {
		if ( command.type === "runtime:previewTree" ) previewNode( command.node );
		if ( command.type === "runtime:selectNode" ) selectNode( command.node );
		if ( command.type === "runtime:forceState" ) void forceState( command.state );
		if ( command.type === "walkKey" ) handleKey( command );
		if ( command.type === "selectElement" ) selectElement( command.element );
		if ( command.type === "refreshSelection" ) {
			if ( selectedRemote ) void refreshRemote();
			else report();
		}
		if ( command.type === "runtime:setVariable" ) {
			setVariable( command.scope, command.name, command.value );
		}
		if ( command.type === "runtime:setRootVariable" ) {
			setRootVariable( command.frame, command.name, command.value );
		}
		if ( command.type === "runtime:frameJoined" ) restoreFrameEdits();
	};

	const annotationOf = ( element: Element ) => {
		const { left, top, width, height } = element.getBoundingClientRect();
		return {
			kind: "element" as const,
			label: friendlyNameOf( element ),
			left,
			top,
			width,
			height
		};
	};

	const remoteAnnotation = () => {
		const outline = selectionOutline();
		if ( !outline ) return [];
		const { left, top, width, height } = placedBounds( outline );
		return [ { kind: "element" as const, label: outline.label, left, top, width, height } ];
	};

	const annotations = () => {
		if ( selectedRemote ) return remoteAnnotation();
		return selected?.isConnected ? [ annotationOf( selected ) ] : [];
	};

	const previewOutline = () => {
		if ( previewedRemote ) return remoteOutline( previewedRemote, previewedRemote.node );
		return previewed?.isConnected && previewed !== selected ? outlineOf( previewed ) : null;
	};

	const drawPreview = ( context: CanvasRenderingContext2D ) => {
		const outline = previewOutline();
		if ( outline ) drawBoxModelOf( context, outline.box, outline.label, outline.quads );
	};

	const showPreview = () => {
		if ( previewed || previewedRemote ) overlay.setLayer( previewLayerName, drawPreview );
		else overlay.removeLayer( previewLayerName );
	};

	const preview = ( element: Element | null ) => {
		previewRequest++;
		previewed = element;
		previewedRemote = null;
		frames.geometry.watch( previewWatch, null );
		showPreview();
	};

	const previewRemote = async ( node: NodeRef ) => {
		const request = ++previewRequest;
		const [ placement, found ] = await Promise.all( [
			node.frame ? frames.placementOf( node.frame ) : null,
			node.frame ? askFrame( node.frame, { kind: "boxOf", id: node.id } ) : null
		] );
		if ( request !== previewRequest ) return;
		previewed = null;
		previewedRemote = placement && found ? { ...placement, ...found, node } : null;
		frames.geometry.watch( previewWatch, previewedRemote ? node : null );
		showPreview();
	};

	const previewNode = ( node: NodeRef | null ) => {
		if ( node?.frame ) void previewRemote( node );
		else preview( node ? tree.elementOf( node.id ) : null );
	};

	return {
		reset: () => {
			preview( null );
			selectElement( null );
			frames.geometry.clear();
			frameEdits.clear();
			commandFrames( { kind: "reset" } );
		},
		saveState: frameEdits.saveState,
		changes: frameChanges( frames, frameEdits.record ),
		handleCommand,
		selection: () => selected,
		selectedNode: () =>
			selectedRemote ? { frame: selectedRemote.token, id: selectedRemote.id } : null,
		pointer,
		annotations
	};
};
