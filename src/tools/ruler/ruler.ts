import { isMovingSurface } from "../../core/color/movingSurfaces";
import { noPixelEdges } from "../../core/color/patchEdges";
import { createPixelSurfaces } from "../../core/color/pixelSurfaces";
import { fontSizeOf, rootFontSize } from "../../core/elements/units";
import { applyAffine } from "../../core/frames/affine";
import { contentMatrixOf, fromFrameRect, toFramePoint } from "../../core/frames/frameGeometry";
import type { FrameElement } from "../../core/frames/frames";
import { frameOfToken, frameTokenOf, isFrameElement } from "../../core/frames/frames";
import { capturePageKeys, pageElementAt, pageTargetAt } from "../../core/input/pageInput";
import type { Point, Rect } from "../../core/overlay/geometry";
import { distanceBetween, toDocumentPoint, toViewportPoint } from "../../core/overlay/geometry";
import type { ViewportSize } from "../../core/overlay/overlay";
import { changeIf, pageWideChange } from "../../core/page/changeSources";
import type { CreateTool, ToolCommand } from "../../core/tool";
import type { Annotation } from "../../shared/capture/screens";
import type { FrameSnap } from "../../shared/frames/frames";
import { maxSnapPoints } from "../../shared/frames/frames";
import { isRecord, restoredFrom } from "../../shared/persistenceProtocol";
import { sendRequest } from "../../shared/protocol";
import type { MeasureAction, MeasureOptions, MeasureState } from "../../shared/toolViews";
import { measureOptionsFrom } from "../../shared/toolViews";
import { isOneOf } from "../../shared/validate";
import type { EdgeIndex } from "./edgeIndex";
import { createEdgeIndex } from "./edgeIndex";
import type { Handle, Hit } from "./editing";
import { boundsOf, cursorFor, hitTest, moveHandle, probesOf, translate } from "./editing";
import type { Measurement, Shape } from "./measurement";
import type { FrameAnchor } from "./measurement";
import { constrainEnd, measurementOfElement, measurementOfRect, pointsOf, sizesOf } from "./measurement";
import type { MeasurementLook, TickUnit } from "./rulerDrawing";
import { drawEdgeRulers, drawMeasurement, drawSnap } from "./rulerDrawing";
import type { Snap } from "./snapping";
import type { ShapeOutline, ShapeProbes, SnapOptions, SnapTarget } from "./snapping";
import { snapDistance, snapKinds, snapPoint, snapShape } from "./snapping";

type Drag = { kind: "create"; start: Point; hasMoved: boolean; anchor?: FrameAnchor } | {
	kind: "handle";
	index: number;
	handle: Handle;
	hasMoved: boolean;
} | { kind: "move"; index: number; from: Point; original: Measurement; hasMoved: boolean };

const layerName = "ruler";
const pixelMaxAgeMs = 5000;
const movingPixelMaxAgeMs = 700;
const pixelIdleMs = 500;
const scrollSettleMs = 300;
const clickTolerancePixels = 3;
const doublePressMs = 500;
const largeNudgePixels = 10;
const removalKeys = [ "Backspace", "Delete" ];

const nudgeByKey: Record<string, Point> = {
	ArrowLeft: { x: -1, y: 0 },
	ArrowRight: { x: 1, y: 0 },
	ArrowUp: { x: 0, y: -1 },
	ArrowDown: { x: 0, y: 1 }
};

const defaultState = {
	measurements: [] as Measurement[],
	shape: "rectangle" as Shape,
	tickUnit: "px" as TickUnit
};

export const createRuler: CreateTool = (
	{ host, shadowRoot, overlay, shield, pixels },
	savedState
) => {
	const restored = restoredFrom( savedState, defaultState );
	let measurements = restored.measurements;
	let shape = restored.shape;
	let options = measureOptionsFrom( isRecord( savedState ) ? savedState : {} );
	let tickUnit = restored.tickUnit;
	let selected: number | null = measurements.length > 0 ? measurements.length - 1 : null;
	let hovered: Hit | null = null;
	let drag: Drag | null = null;
	let snap: Snap | null = null;
	let pointer: Point | null = null;
	let releaseInput = () => {};
	let pixelTimer: ReturnType<typeof setTimeout> | undefined;
	let frameSnap: { frame: FrameElement; token: string; snap: FrameSnap } | null = null;
	let pendingFrameRequest: { frame: FrameElement; points: Point[] } | null = null;
	let isAskingFrame = false;
	const frameScrolls = new Map<string, Point>();
	const pixelSurfaces = createPixelSurfaces( host, pixels );
	let edgeIndex: EdgeIndex | null = null;
	let pendingMove: PointerEvent | null = null;
	let moveFrame: number | null = null;

	const askFrame = async () => {
		if ( isAskingFrame || !pendingFrameRequest ) return;
		const { frame, points } = pendingFrameRequest;
		pendingFrameRequest = null;
		const token = frameTokenOf( frame );
		if ( !token ) return;
		const framePoints = points.flatMap( ( point ) => toFramePoint( frame, point ) ?? [] );
		if ( framePoints.length === 0 ) return;
		isAskingFrame = true;
		const snapInFrame = await sendRequest( {
			type: "frameSnapTargets",
			token,
			points: framePoints,
			extended: options.snapsToExtended
		} )
			.catch( () => null );
		isAskingFrame = false;
		frameSnap = snapInFrame ? { frame, token, snap: snapInFrame } : null;
		if ( snapInFrame ) frameScrolls.set( token, snapInFrame.scroll );
		overlay.requestDraw();
		void askFrame();
	};

	const frameUnder = ( viewportPoint: Point ) => {
		const element = pageTargetAt( host, viewportPoint.x, viewportPoint.y );
		return isFrameElement( element ) ? element : null;
	};

	const frameTargetsAt = ( points: Point[] ): SnapTarget[] => {
		const frame = points.map( frameUnder ).find( ( found ) => found !== null ) ?? null;
		if ( !frame ) {
			frameSnap = null;
			return [];
		}
		pendingFrameRequest = { frame, points: points.slice( 0, maxSnapPoints ) };
		void askFrame();
		if ( frameSnap?.frame !== frame ) return [];
		return frameSnap.snap.targets.map( ( { rect, kind } ) => ( {
			rect: fromFrameRect( frame, rect ),
			kind: isOneOf( snapKinds, kind ) ? kind : "border"
		} ) );
	};

	const anchorAt = ( viewportPoint: Point ): FrameAnchor | undefined => {
		const frame = frameUnder( viewportPoint );
		if ( !frame || frameSnap?.frame !== frame ) return undefined;
		return {
			token: frameSnap.token,
			scrollX: frameSnap.snap.scroll.x,
			scrollY: frameSnap.snap.scroll.y
		};
	};

	const viewportShiftIn = ( token: string, shift: Point ) => {
		const frame = frameOfToken( token );
		if ( !frame ) return shift;
		const [ a, b, c, d ] = contentMatrixOf( frame );
		return applyAffine( [ a, b, c, d, 0, 0 ], shift );
	};

	const followFrameScroll = ( token: string, { x, y }: Point ) => {
		const last = frameScrolls.get( token );
		frameScrolls.set( token, { x, y } );
		if ( !last || ( last.x === x && last.y === y ) ) return;
		let didMove = false;
		measurements = measurements.map( ( measurement ) => {
			const anchor = measurement.anchor;
			if ( anchor?.token !== token ) return measurement;
			if ( anchor.scrollX === x && anchor.scrollY === y ) return measurement;
			didMove = true;
			const moved = translate(
				measurement,
				viewportShiftIn( token, { x: anchor.scrollX - x, y: anchor.scrollY - y } )
			);
			return { ...moved, anchor: { token, scrollX: x, scrollY: y } };
		} );
		snap = null;
		frameSnap = null;
		if ( didMove ) showMeasurements();
		else overlay.requestDraw();
	};

	const selectedMeasurement = () => ( selected === null ? undefined : measurements[selected] );

	const showMeasurements = () => overlay.requestDraw();

	const state = (): MeasureState => ( {
		shape,
		unit: tickUnit,
		options,
		rootFontSize: rootFontSize(),
		measurements: measurements.map( ( measurement, index ) => ( {
			index,
			shape: measurement.shape,
			isSelected: index === selected,
			points: pointsOf( measurement ),
			sizes: sizesOf( measurement ),
			fontBases: { root: rootFontSize(), element: measurement.emBase }
		} ) )
	} );

	const setOption = ( key: keyof MeasureOptions, value: boolean | number ) => {
		if ( key === "gridSize" && typeof value === "number" ) {
			options = { ...options, gridSize: Math.max( value, 2 ) };
		}
		if ( key !== "gridSize" && typeof value === "boolean" ) {
			options = { ...options, [key]: value };
		}
		snap = null;
		if ( options.snapsToEdges && isMeasuring ) void pixels.ensure( pixelMaxAgeMs );
		if ( isMeasuring ) keepEdgeIndex();
		overlay.requestDraw();
	};

	const run = ( action: MeasureAction ) => {
		if ( action.kind === "shape" ) shape = action.shape;
		if ( action.kind === "unit" ) tickUnit = action.unit;
		if ( action.kind === "option" ) setOption( action.key, action.value );
		if ( action.kind === "select" ) {
			selected = action.index !== null && measurements[action.index] ? action.index : null;
		}
		if ( action.kind === "delete" ) removeAt( action.index );
		if ( action.kind === "clearAll" ) clearAll();
		overlay.requestDraw();
	};

	const replaceAt = ( index: number, measurement: Measurement ) => {
		measurements = measurements.map( (
			existing,
			position
		) => ( position === index ? measurement : existing ) );
		showMeasurements();
	};

	const add = ( measurement: Measurement ) => {
		measurements = [ ...measurements, measurement ];
		selected = measurements.length - 1;
		showMeasurements();
	};

	let isMeasuring = false;

	const removeAt = ( removed: number | null ) => {
		measurements = measurements.filter( ( _measurement, index ) => index !== removed );
		selected = measurements.length > 0 ? measurements.length - 1 : null;
		showMeasurements();
	};

	const removeSelected = () => removeAt( selected );

	const clearAll = () => {
		measurements = [];
		selected = null;
		showMeasurements();
	};

	const others = ( excludedIndex: number | null ) =>
		measurements.filter( ( _measurement, index ) => index !== excludedIndex );

	const otherBoundsInViewport = ( excludedIndex: number | null ): Rect[] =>
		others( excludedIndex )
			.filter( ( measurement ) => measurement.shape === "rectangle" )
			.map( ( measurement ) => {
				const bounds = boundsOf( measurement );
				const { x, y } = toViewportPoint( { x: bounds.left, y: bounds.top } );
				return { ...bounds, left: x, top: y };
			} );

	const otherShapes = ( excludedIndex: number | null ): ShapeOutline[] =>
		others( excludedIndex ).flatMap( ( measurement ): ShapeOutline[] => {
			const from = toViewportPoint( measurement.start );
			const to = toViewportPoint( measurement.end );
			if ( measurement.shape === "line" ) return [ { kind: "segment", from, to } ];
			if ( measurement.shape === "circle" ) {
				return [ { kind: "circle", center: from, radius: distanceBetween( from, to ) } ];
			}
			return [];
		} );

	const keepClear = (): Rect[] => {
		const active = selectedMeasurement();
		const bounds = active ? boundsOf( active ) : null;
		const corner = bounds ? toViewportPoint( { x: bounds.left, y: bounds.top } ) : null;
		return [
			...( pointer ? [ { left: pointer.x, top: pointer.y, width: 0, height: 0 } ] : [] ),
			...( bounds && corner ? [ { ...bounds, left: corner.x, top: corner.y } ] : [] )
		];
	};

	const editedIndex = () => {
		if ( !drag ) return null;
		if ( drag.kind === "create" ) return drag.hasMoved ? selected : null;
		return drag.index;
	};

	const keepEdgeIndex = () => {
		const wantsIndex = options.snapsToEdges && options.snapsToBoxes && options.snapsToExtended;
		if ( wantsIndex ) edgeIndex ??= createEdgeIndex( host );
		if ( wantsIndex ) return;
		edgeIndex?.dispose();
		edgeIndex = null;
	};

	const extendedTargets = ( probes: ShapeProbes ) =>
		edgeIndex?.near( probes.xs, probes.ys, snapDistance ) ?? [];

	const viewportCenter = (): Point => ( {
		x: overlay.canvas.clientWidth / 2,
		y: overlay.canvas.clientHeight / 2
	} );

	const snapOptionsAt = ( framePoints: Point[] ): SnapOptions => {
		const frameTargets = frameTargetsAt( framePoints );
		const toMeasurements = options.snapsToMeasurements;
		return {
			measurementRects: toMeasurements ? otherBoundsInViewport( editedIndex() ) : [],
			shapes: toMeasurements ? otherShapes( editedIndex() ) : [],
			pixelEdgesAt: ( points ) =>
				options.snapsToPixels
					? pixelSurfaces.edgesNear( points, snapDistance )
					: points.map( () => noPixelEdges ),
			gridSize: options.snapsToGrid ? options.gridSize : null,
			center: options.snapsToCenter ? viewportCenter() : null,
			extendedTargets,
			boxes: options.snapsToBoxes,
			from: { edges: options.snapsFromEdges, center: options.snapsFromCenter },
			frameTargets: options.snapsToBoxes ? frameTargets : []
		};
	};

	const drawnShape = ( start: Point, cursor: Point, event: PointerEvent ) => {
		const constrained = event.shiftKey ? constrainEnd( shape, start, cursor ) : cursor;
		return drawnFrom( shape, start, constrained, event.altKey );
	};

	const shapeDuring = ( current: Drag, event: PointerEvent ) => {
		if ( current.kind === "create" ) {
			return ( cursor: Point ): Measurement => ( {
				shape,
				...drawnShape( current.start, cursor, event ),
				emBase: 0
			} );
		}
		if ( current.kind === "move" ) {
			return ( cursor: Point ) =>
				translate( current.original, {
					x: cursor.x - current.from.x,
					y: cursor.y - current.from.y
				} );
		}
		const measurement = measurements[current.index];
		return measurement
			? ( cursor: Point ) => moveHandle( measurement, current.handle, cursor )
			: null;
	};

	const inViewport = ( measurement: Measurement ): Measurement => ( {
		...measurement,
		start: toViewportPoint( measurement.start ),
		end: toViewportPoint( measurement.end )
	} );

	const resolvePoint = ( event: PointerEvent ): Point => {
		const raw = { x: event.clientX, y: event.clientY };
		if ( !options.snapsToEdges ) {
			snap = null;
			return raw;
		}
		const shapeDuringDrag = drag ? shapeDuring( drag, event ) : null;
		const probesAt = shapeDuringDrag
			? ( cursor: Point ) =>
				probesOf( inViewport( shapeDuringDrag( toDocumentPoint( cursor ) ) ) )
			: null;
		const framePoints = probesAt ? [ raw, ...probesAt( raw ).points ] : [ raw ];
		const snapOptions = snapOptionsAt( framePoints );
		const pointSnap = snapPoint( host, raw, snapOptions );
		const movesVertexOntoShape = pointSnap.onShape !== null && drag?.kind !== "move";
		snap = probesAt && !movesVertexOntoShape
			? snapShape( host, raw, probesAt, snapOptions )
			: pointSnap;
		return snap.point;
	};

	const pixelMaxAgeAt = ( point: Point | null ) =>
		point && isMovingSurface( pageElementAt( host, point.x, point.y ) )
			? movingPixelMaxAgeMs
			: pixelMaxAgeMs;

	const refreshPixelsSoon = ( delayMs: number, duringDrag: boolean ) => {
		clearTimeout( pixelTimer );
		if ( !options.snapsToEdges ) return;
		pixelTimer = setTimeout( () => {
			const isAllowed = duringDrag || !drag;
			if ( isAllowed && !pixels.isFresh( pixelMaxAgeAt( pointer ) ) ) void pixels.refresh();
		}, delayMs );
	};

	const onScroll = ( event: Event ) => {
		if ( event.target !== document ) pixels.invalidate();
		refreshPixelsSoon( scrollSettleMs, true );
	};

	const onResize = () => refreshPixelsSoon( scrollSettleMs, false );

	const emBaseAt = ( viewportPoint: Point ) => {
		const element = pageElementAt( host, viewportPoint.x, viewportPoint.y );
		return element ? fontSizeOf( element ) : rootFontSize();
	};

	const fitToElementAt = ( viewportPoint: Point ) => {
		const element = pageTargetAt( host, viewportPoint.x, viewportPoint.y );
		const hit = isFrameElement( element ) && frameSnap?.frame === element
			? frameSnap.snap.hit
			: null;
		const anchor = anchorAt( viewportPoint );
		if ( hit && isFrameElement( element ) ) {
			add( {
				...measurementOfRect(
					shape,
					fromFrameRect( element, hit.rect ),
					hit.radius,
					hit.emBase
				),
				...( anchor ? { anchor } : {} )
			} );
			return;
		}
		if ( element ) add( measurementOfElement( shape, element, fontSizeOf( element ) ) );
	};

	const showCursor = () => {
		shield.element.style.cursor = cursorFor(
			drag?.kind === "create" ? null : hovered,
			drag !== null
		);
	};

	let lastPress: { time: number; point: Point } | null = null;

	const isSecondPress = ( time: number, point: Point ) => {
		const previous = lastPress;
		lastPress = { time, point };
		return previous !== null
			&& time - previous.time <= doublePressMs
			&& distanceBetween( previous.point, point ) <= clickTolerancePixels;
	};

	const startDrag = ( event: PointerEvent ) => {
		flushMove();
		if ( event.button !== 0 ) return;
		pixelSurfaces.forgetOffscreen();
		const point = toDocumentPoint( resolvePoint( event ) );
		const pressed = toDocumentPoint( { x: event.clientX, y: event.clientY } );
		const reachesOver = isSecondPress( event.timeStamp, pressed );
		const hit = hitTest( measurements, pressed, reachesOver ? null : selected );
		if ( hit ) selected = hit.index;
		if ( hit?.kind === "handle" ) {
			drag = {
				kind: "handle",
				index: hit.index,
				handle: hit.handle,
				hasMoved: false
			};
		} else if ( hit?.kind === "body" ) {
			const original = measurements[hit.index];
			if ( original ) {
				drag = {
					kind: "move",
					index: hit.index,
					from: pressed,
					original,
					hasMoved: false
				};
			}
		} else {
			drag = {
				kind: "create",
				start: point,
				hasMoved: false,
				anchor: anchorAt( { x: event.clientX, y: event.clientY } )
			};
		}
		showMeasurements();
		showCursor();
	};

	const drawnFrom = ( drawnShape: Shape, origin: Point, cursor: Point, fromCenter: boolean ) => {
		if ( drawnShape === "line" ) return { start: origin, end: cursor };
		if ( drawnShape === "rectangle" ) {
			return fromCenter
				? { start: { x: origin.x * 2 - cursor.x, y: origin.y * 2 - cursor.y }, end: cursor }
				: { start: origin, end: cursor };
		}
		if ( fromCenter ) return { start: origin, end: cursor };
		const radius = Math.max( Math.abs( cursor.x - origin.x ), Math.abs( cursor.y - origin.y ) )
			/ 2;
		const center = {
			x: origin.x + Math.sign( cursor.x - origin.x || 1 ) * radius,
			y: origin.y + Math.sign( cursor.y - origin.y || 1 ) * radius
		};
		return { start: center, end: { x: center.x + radius, y: center.y } };
	};

	const continueCreate = (
		current: Extract<Drag, { kind: "create" }>,
		point: Point,
		event: PointerEvent
	) => {
		if ( !current.hasMoved && distanceBetween( current.start, point ) < clickTolerancePixels ) {
			return;
		}
		const { start, end } = drawnShape( current.start, point, event );
		const measurement: Measurement = {
			shape,
			start,
			end,
			emBase: emBaseAt( { x: event.clientX, y: event.clientY } ),
			...( current.anchor ? { anchor: current.anchor } : {} )
		};
		if ( current.hasMoved && selected !== null ) replaceAt( selected, measurement );
		else add( measurement );
		current.hasMoved = true;
	};

	const continueDrag = ( event: PointerEvent ) => {
		const viewportPoint = resolvePoint( event );
		const point = toDocumentPoint( viewportPoint );
		pointer = viewportPoint;
		if ( !drag ) refreshPixelsSoon( pixelIdleMs, false );
		if ( !drag ) {
			hovered = hitTest(
				measurements,
				toDocumentPoint( { x: event.clientX, y: event.clientY } ),
				selected
			);
		} else if ( drag.kind === "create" ) continueCreate( drag, point, event );
		else if ( drag.kind === "handle" ) {
			const measurement = measurements[drag.index];
			if ( measurement ) {
				replaceAt(
					drag.index,
					moveHandle( measurement, drag.handle, point )
				);
			}
			drag.hasMoved = true;
		} else {
			replaceAt(
				drag.index,
				translate( drag.original, { x: point.x - drag.from.x, y: point.y - drag.from.y } )
			);
			drag.hasMoved = true;
		}
		showCursor();
		overlay.requestDraw();
	};

	const flushMove = () => {
		if ( moveFrame !== null ) cancelAnimationFrame( moveFrame );
		moveFrame = null;
		const event = pendingMove;
		pendingMove = null;
		if ( event ) continueDrag( event );
	};

	const queueMove = ( event: PointerEvent ) => {
		pendingMove = event;
		moveFrame ??= requestAnimationFrame( flushMove );
	};

	const endDrag = ( event: PointerEvent ) => {
		flushMove();
		pixelSurfaces.forgetOffscreen();
		if ( drag?.kind === "create" && !drag.hasMoved ) {
			fitToElementAt( {
				x: event.clientX,
				y: event.clientY
			} );
		}
		drag = null;
		showCursor();
		overlay.requestDraw();
	};

	const handleKey = ( event: KeyboardEvent ) => {
		const active = selectedMeasurement();
		if ( !active || selected === null ) return false;
		if ( removalKeys.includes( event.key ) ) {
			removeSelected();
			return true;
		}
		const nudge = nudgeByKey[event.key];
		if ( !nudge ) return false;
		const distance = event.shiftKey ? largeNudgePixels : 1;
		const offset = { x: nudge.x * distance, y: nudge.y * distance };
		replaceAt(
			selected,
			event.altKey
				? { ...active, end: { x: active.end.x + offset.x, y: active.end.y + offset.y } }
				: translate( active, offset )
		);
		return true;
	};

	const lookOf = ( index: number ): MeasurementLook => {
		if ( index === selected ) return "selected";
		return hovered?.index === index ? "hovered" : "idle";
	};

	const drawLayer = ( context: CanvasRenderingContext2D, viewport: ViewportSize ) => {
		measurements.forEach( ( measurement, index ) =>
			drawMeasurement( context, measurement, lookOf( index ), tickUnit )
		);
		if ( !isMeasuring ) return;
		if ( snap ) drawSnap( context, viewport, snap );
		if ( options.edgeRulersVisible ) {
			drawEdgeRulers( context, viewport, tickUnit, pointer, keepClear() );
		}
	};

	const take = () => {
		isMeasuring = true;
		const releasePointer = shield.capture( {
			onDown: startDrag,
			onMove: queueMove,
			onUp: endDrag,
			onLeave: () => {
				if ( drag ) return;
				pendingMove = null;
				pointer = null;
				snap = null;
				hovered = null;
				showCursor();
				overlay.requestDraw();
			}
		} );
		const releaseKeys = capturePageKeys( { host, shadowRoot }, handleKey );
		const scrollOptions = { capture: true, passive: true };
		window.addEventListener( "scroll", onScroll, scrollOptions );
		window.addEventListener( "resize", onResize );
		releaseInput = () => {
			releasePointer();
			releaseKeys();
			clearTimeout( pixelTimer );
			if ( moveFrame !== null ) cancelAnimationFrame( moveFrame );
			moveFrame = null;
			pendingMove = null;
			window.removeEventListener( "scroll", onScroll, scrollOptions );
			window.removeEventListener( "resize", onResize );
			edgeIndex?.dispose();
			edgeIndex = null;
		};
		keepEdgeIndex();
		if ( options.snapsToEdges ) void pixels.ensure( pixelMaxAgeMs );
		overlay.requestDraw();
	};

	const release = () => {
		isMeasuring = false;
		releaseInput();
		releaseInput = () => {};
		drag = null;
		snap = null;
		hovered = null;
		pointer = null;
		shield.element.style.cursor = "";
		overlay.requestDraw();
	};

	const pointerHandlers = {
		show: () => overlay.setLayer( layerName, drawLayer ),
		hide: () => overlay.removeLayer( layerName ),
		take,
		release
	};

	const annotations = (): Annotation[] =>
		measurements.map( ( measurement ) => {
			const bounds = boundsOf( measurement );
			const corner = toViewportPoint( { x: bounds.left, y: bounds.top } );
			const length = Math.round( distanceBetween( measurement.start, measurement.end ) );
			return {
				kind: "measurement",
				label: measurement.shape === "rectangle"
					? `${Math.round( bounds.width )} × ${Math.round( bounds.height )}`
					: `${length}px`,
				left: corner.x,
				top: corner.y,
				width: bounds.width,
				height: bounds.height
			};
		} );

	const changes = () =>
		changeIf(
			measurements.length > 0,
			() => pageWideChange( "measurements", "Measurements", String( measurements.length ) ),
			clearAll
		);

	return {
		pointer: pointerHandlers,
		state,
		annotations,
		changes,
		handleCommand: ( command: ToolCommand ) => {
			if ( command.type === "runtime:toolAction" && command.view.tool === "Ruler" ) {
				run( command.view.action );
			}
			if ( command.type === "runtime:frameBoxes" ) {
				followFrameScroll( command.token, command.scroll );
			}
		},
		reset: clearAll,
		saveState: () => ( {
			measurements,
			shape,
			...options,
			tickUnit
		} )
	};
};
