import type { BackdropImage, ComponentCapture } from "../../shared/capture/components";
import type { PromoteDirection, PromotedNode } from "../../shared/frames/frameQueries";
import type { FrameCaptured } from "../../shared/frames/frames";
import type { TracedCall } from "../../shared/motion/motionSources";
import { sendRequest } from "../../shared/protocol";
import type { Token } from "../../shared/tokens/tokens";
import { createSandbox } from "../../tools/rip/sandbox";
import type { PixelSource } from "../color/pixels";
import type { BoxModel } from "../elements/boxModel";
import { shiftBoxModel } from "../elements/boxModel";
import { mapRectBounds } from "../frames/affine";
import { askFrame } from "../frames/frameClient";
import { contentMatrixOf, createRemoteHover } from "../frames/frameGeometry";
import type { FrameElement, RemoteTarget } from "../frames/frames";
import { isFrameElement } from "../frames/frames";
import { capturePageKeys, pageTargetAt } from "../input/pageInput";
import { directionOf } from "../input/walk";
import type { Point, Rect } from "../overlay/geometry";
import { distanceBetween, rectBetween } from "../overlay/geometry";
import type { Overlay } from "../overlay/overlay";
import { drawLabel, overlayColors } from "../overlay/overlayDrawing";
import type { Shield } from "../overlay/shield";
import { shortNameOf } from "../selectors/selector";
import { backdropImageOf, backdropImageOfBox } from "./backdropImage";
import type { CaptureParts } from "./capture";
import { captureComponentWithParts, readable } from "./capture";
import { imageCaptureOf } from "./imageCapture";
import type { InteractionRecording } from "./interaction/interactionRecording";
import { startInteractionRecording } from "./interaction/interactionRecording";
import type { InteractionBook } from "./interaction/interactionScript";
import { createInteractionBook, interactionResultOf, withInteraction } from "./interaction/interactionScript";
import { stillsOf } from "./liveMedia";
import { motionSourcesOf } from "./motion/motionSources";
import { recordWithSources } from "./motion/recordWithSources";
import { adjust, promote } from "./promote";

type Backdrop = () => Promise<BackdropImage | null>;

type Captured = {
	capture: ComponentCapture;
	box?: Rect;
	element?: Element;
	parts?: CaptureParts;
	backdrop?: Backdrop;
	calls?: TracedCall[];
};

type RemoteCapture = {
	frame: FrameElement;
	token: string;
	selector: string;
	label: string;
	box: BoxModel;
	offset: Point;
};

type Refine = ( capture: ComponentCapture ) => ComponentCapture;

type CaptureModeOptions = {
	host: HTMLElement;
	shadowRoot: ShadowRoot;
	overlay: Overlay;
	shield: Shield;
	pixels: PixelSource;
	loadTokens: () => Promise<Token[]>;
	onCaptured: (
		capture: ComponentCapture,
		box: Rect | undefined,
		element: Element | undefined,
		backdrop: Backdrop
	) => Promise<void>;
	onStatus: ( text: string ) => void;
	copiesJavaScript: () => boolean;
	setPassThrough: ( enabled: boolean ) => void;
	onRefined: ( refine: Refine ) => Promise<void>;
	withHostAway: <Result>( work: () => Promise<Result> ) => Promise<Result>;
};

type Interaction = {
	root: Element;
	book: InteractionBook;
	stop: () => InteractionRecording;
	destroy: () => void;
};

type RemoteInteraction = {
	target: RemoteCapture;
	calls: TracedCall[];
};

const layerName = "capture";

const withFrameSources = async ( { capture, calls }: FrameCaptured ) =>
	capture.motion && calls.length > 0
		? { ...capture, motion: { ...capture.motion, sources: await motionSourcesOf( calls ) } }
		: capture;

const withoutRecordingFlag = (
	{ isRecordingInteraction: _recording, ...capture }: ComponentCapture
): ComponentCapture => capture;
const interactionLayerName = "captureInteraction";
const labelGap = 12;
const dragThreshold = 4;
const regionName = "Region";

const captureLimits = {
	maxElements: 3000,
	maxArea: 4_000_000,
	maxMedia: 40
};

const captureAllowed = ( element: Element ) => {
	const rect = element.getBoundingClientRect();
	return element.querySelectorAll( "*" ).length <= captureLimits.maxElements
		&& rect.width * rect.height <= captureLimits.maxArea
		&& element.querySelectorAll( "iframe, canvas, video, object, embed" ).length
			<= captureLimits.maxMedia;
};

export const createCaptureMode = (
	{
		host,
		shadowRoot,
		overlay,
		shield,
		pixels,
		loadTokens,
		onCaptured,
		onStatus,
		copiesJavaScript,
		setPassThrough,
		onRefined,
		withHostAway
	}: CaptureModeOptions
) => {
	let hovered: Element | null = null;
	let target: Element | null = null;
	let pressedTarget: Element | null = null;
	let lastPoint: Point | null = null;
	let adjustedAt: Point | null = null;
	let dragStart: Point | null = null;
	let region: Rect | null = null;
	let ignoreNextClick = false;
	let isCapturing = false;
	let remote: RemoteCapture | null = null;
	let remoteRequest = 0;
	let interaction: Interaction | null = null;
	let remoteInteraction: RemoteInteraction | null = null;
	let release = () => {};

	const promoteRemote = async (
		current: { frame: FrameElement; token: string; selector: string; offset: Point },
		direction: PromoteDirection | null,
		fit: ( promoted: PromotedNode ) => Point
	) => {
		const request = ++remoteRequest;
		const promoted = await askFrame( current.token, {
			kind: "promote",
			selector: current.selector,
			direction
		} );
		if ( request !== remoteRequest || !promoted ) return;
		const offset = fit( promoted );
		remote = {
			frame: current.frame,
			token: current.token,
			selector: promoted.selector,
			label: promoted.label,
			box: shiftBoxModel( promoted.box, offset ),
			offset
		};
		overlay.requestDraw();
	};

	const followRemoteHit = ( next: RemoteTarget | null ) => {
		if ( !next ) {
			remoteRequest++;
			remote = null;
			overlay.requestDraw();
			return;
		}
		const { frame, hit } = next;
		void promoteRemote(
			{ frame, token: hit.token, selector: hit.selector, offset: { x: 0, y: 0 } },
			null,
			( { from } ) => ( {
				x: hit.box.border.left - from.border.left,
				y: hit.box.border.top - from.border.top
			} )
		);
	};

	const remoteHover = createRemoteHover( followRemoteHit );

	const remoteBounds = ( { frame, box }: RemoteCapture ) =>
		mapRectBounds( contentMatrixOf( frame ), box.border );

	const drawRegion = (
		context: CanvasRenderingContext2D,
		{ left, top, width, height }: Rect
	) => {
		context.strokeStyle = overlayColors.accent;
		context.fillStyle = overlayColors.accentFill;
		context.lineWidth = 1;
		context.setLineDash( [ 4, 3 ] );
		context.fillRect( left, top, width, height );
		context.strokeRect( left + 0.5, top + 0.5, width, height );
		context.setLineDash( [] );
		drawLabel(
			context,
			`${Math.round( width )} × ${Math.round( height )}`,
			left + width / 2,
			top + height + labelGap,
			overlayColors.accent
		);
	};

	const draw = ( context: CanvasRenderingContext2D ) => {
		if ( region ) {
			drawRegion( context, region );
			return;
		}
		const box = remote
			? remoteBounds( remote )
			: target?.isConnected
			? target.getBoundingClientRect()
			: null;
		if ( !box ) return;
		const { left, top, width, height } = box;
		context.strokeStyle = overlayColors.accent;
		context.fillStyle = overlayColors.accentFill;
		context.lineWidth = 2;
		context.setLineDash( [ 6, 3 ] );
		context.fillRect( left, top, width, height );
		context.strokeRect( left, top, width, height );
		drawLabel(
			context,
			`Capture ${remote ? remote.label : target ? shortNameOf( target ) : ""}`,
			left + width / 2,
			top + height + labelGap,
			overlayColors.accent
		);
	};

	const drawInteraction = ( context: CanvasRenderingContext2D ) => {
		const root = interaction?.root ?? remoteInteraction?.target.frame;
		if ( !root?.isConnected ) return;
		const { left, top, width, height } = root.getBoundingClientRect();
		context.strokeStyle = overlayColors.accent;
		context.lineWidth = 2;
		context.setLineDash( [ 6, 3 ] );
		context.strokeRect( left, top, width, height );
		context.setLineDash( [] );
		drawLabel(
			context,
			"Recording interaction",
			left + width / 2,
			top + height + labelGap,
			overlayColors.accent
		);
	};

	const exclusively = async (
		status: string,
		failure: string,
		work: () => Promise<Captured>
	) => {
		if ( isCapturing ) {
			onStatus( "Still capturing" );
			return null;
		}
		isCapturing = true;
		onStatus( status );
		try {
			const captured = await work().catch( ( error ) => {
				console.error( "StyleTools capture failed", error );
				return null;
			} );
			if ( !captured ) {
				onStatus( failure );
				return null;
			}
			await onCaptured(
				captured.capture,
				captured.box,
				captured.element,
				captured.backdrop ?? ( async () => null )
			);
			return captured;
		} finally {
			isCapturing = false;
		}
	};

	const startInteraction = ( capture: ComponentCapture, parts: CaptureParts ) => {
		const sandbox = createSandbox( shadowRoot );
		const book = createInteractionBook( {
			...parts,
			stateRules: capture.unoptimized?.rules ?? capture.rules,
			sandbox,
			readable
		} );
		const recorder = startInteractionRecording( parts.root, {
			onNewElements: book.describe,
			onStep: ( count ) => onStatus( `Recorded ${count} ${count === 1 ? "step" : "steps"}` )
		} );
		interaction = {
			root: parts.root,
			book,
			stop: recorder.stop,
			destroy: () => sandbox.destroy()
		};
		hovered = null;
		target = null;
		setPassThrough( true );
		overlay.setLayer( interactionLayerName, drawInteraction );
		onStatus( "Recording interaction" );
	};

	const startRemoteInteraction = ( remoteTarget: RemoteCapture, calls: TracedCall[] ) => {
		remoteInteraction = { target: remoteTarget, calls };
		hovered = null;
		target = null;
		setPassThrough( true );
		overlay.setLayer( interactionLayerName, drawInteraction );
		onStatus( "Recording interaction" );
	};

	const finishInteraction = async () => {
		if ( remoteInteraction ) {
			const current = remoteInteraction;
			remoteInteraction = null;
			setPassThrough( false );
			overlay.removeLayer( interactionLayerName );
			try {
				const answer = await sendRequest( {
					type: "frameCapture",
					token: current.target.token,
					selector: current.target.selector
				} ) as (FrameCaptured & { stateCount?: number }) | null;
				if ( !answer ) throw new Error( "No capture" );
				const refined = await withFrameSources( {
					capture: answer.capture,
					calls: current.calls
				} );
				await onRefined( ( capture ) => ( {
					...withoutRecordingFlag( capture ),
					unoptimized: refined.unoptimized
				} ) );
				onStatus(
					answer.stateCount
						? `Recorded ${answer.stateCount} states`
						: "No interaction recorded"
				);
			} catch {
				await onRefined( withoutRecordingFlag );
				onStatus( "The interaction couldn't be recorded" );
			}
			return;
		}
		const current = interaction;
		if ( !current ) return;
		interaction = null;
		setPassThrough( false );
		overlay.removeLayer( interactionLayerName );
		try {
			const result = interactionResultOf( current.stop(), current.book );
			await onRefined( ( capture ) => withInteraction( capture, result ) );
			onStatus(
				result.script ? `Recorded ${result.stateCount} states` : "No interaction recorded"
			);
		} catch {
			await onRefined( withoutRecordingFlag );
			onStatus( "The interaction couldn't be recorded" );
		} finally {
			current.destroy();
		}
	};

	const showRecordingProgress = ( elapsedMs: number ) =>
		onStatus( `Recording motion ${Math.round( elapsedMs / 1000 )}s` );

	const capturingStatus = () => copiesJavaScript() ? "Recording motion" : "Capturing";

	const capture = async ( element: Element ) => {
		if ( !captureAllowed( element ) ) {
			onStatus( "This element is too large to capture. Select a smaller part." );
			return;
		}
		const copiesJs = copiesJavaScript();
		const captured = await exclusively(
			capturingStatus(),
			"This element couldn't be captured",
			() =>
				withHostAway( async () => {
					const { recording, sources } = copiesJs
						? await recordWithSources( element, showRecordingProgress )
						: { recording: null, sources: [] };
					const live = recording?.root ?? element;
					const box = live.getBoundingClientRect();
					const stills = await stillsOf( live, pixels );
					const { capture: captured, parts } = await captureComponentWithParts( live, {
						shadowRoot,
						tokens: await loadTokens(),
						recording,
						motionSources: sources,
						stills
					} );
					return {
						capture: { ...captured, isRecordingInteraction: copiesJs },
						box,
						element: live,
						parts,
						backdrop: () => backdropImageOf( live, pixels )
					};
				} )
		);
		if ( !copiesJs || !captured ) return;
		if ( captured.parts?.root.isConnected ) {
			startInteraction(
				captured.capture,
				captured.parts
			);
		} else await onRefined( withoutRecordingFlag );
	};

	const hideRemote = ( { token, selector }: RemoteCapture ) => async () => {
		await askFrame( token, { kind: "hideNode", selector, hidden: true } );
		return () => askFrame( token, { kind: "hideNode", selector, hidden: false } );
	};

	const captureRemote = ( target: RemoteCapture ) =>
		exclusively( capturingStatus(), "This element couldn't be captured", async () => {
			const captured = await sendRequest( {
				type: "frameCapture",
				token: target.token,
				selector: target.selector
			} );
			if ( !captured ) throw new Error( "No capture" );
			const box = remoteBounds( target );
			return {
				capture: await withFrameSources( captured ),
				box,
				backdrop: () => backdropImageOfBox( box, pixels, hideRemote( target ) ),
				calls: captured.calls
			};
		} )
			.then( ( captured ) => {
				if ( captured?.capture.isRecordingInteraction ) {
					startRemoteInteraction( target, captured.calls ?? [] );
				}
				return captured;
			} );

	const captureRegion = ( rect: Rect ) =>
		exclusively( "Capturing region", "This region couldn't be captured", async () => {
			await pixels.refresh();
			const dataUrl = await pixels.crop( rect );
			if ( !dataUrl ) throw new Error( "No pixels" );
			return { capture: imageCaptureOf( dataUrl, rect, regionName ) };
		} );

	const pointOf = ( event: PointerEvent ): Point => ( { x: event.clientX, y: event.clientY } );

	const keepsAdjustedTarget = ( point: Point ) =>
		adjustedAt !== null
		&& ( target?.isConnected === true || remote !== null )
		&& distanceBetween( adjustedAt, point ) < dragThreshold;

	const hover = ( point: Point ) => {
		lastPoint = point;
		if ( keepsAdjustedTarget( point ) ) return;
		adjustedAt = null;
		const element = pageTargetAt( host, point.x, point.y );
		if ( isFrameElement( element ) ) {
			hovered = element;
			target = null;
			remoteHover.track( element, point.x, point.y );
			return;
		}
		if ( remote ) remoteHover.clear();
		if ( element === hovered && ( !element || target?.isConnected ) ) return;
		hovered = element;
		target = element ? promote( element ) : null;
		overlay.requestDraw();
	};

	const handleKey = ( keyPress: KeyboardEvent ) => {
		const direction = directionOf( keyPress );
		if ( direction !== "parent" && direction !== "child" ) return false;
		if ( remote ) {
			const { offset } = remote;
			void promoteRemote( remote, direction, () => offset );
		} else if ( target ) target = adjust( target, direction );
		else return false;
		adjustedAt = lastPoint;
		overlay.requestDraw();
		return true;
	};

	const clickedTarget = () => {
		const pressed = pressedTarget;
		pressedTarget = null;
		if ( pressed?.isConnected ) return pressed;
		if ( target?.isConnected ) return target;
		const element = lastPoint ? pageTargetAt( host, lastPoint.x, lastPoint.y ) : null;
		return element && !isFrameElement( element ) ? promote( element ) : null;
	};

	const stop = () => {
		void finishInteraction();
		release();
		release = () => {};
		hovered = null;
		target = null;
		pressedTarget = null;
		lastPoint = null;
		adjustedAt = null;
		dragStart = null;
		region = null;
		remoteHover.clear();
		overlay.removeLayer( layerName );
	};

	const start = () => {
		stop();
		overlay.setLayer( layerName, draw );
		const stopPicking = shield.capture( {
			onDown: ( event ) => {
				if ( event.button !== 0 ) return;
				dragStart = pointOf( event );
				pressedTarget = target;
			},
			onMove: ( event ) => {
				const point = pointOf( event );
				if ( !dragStart ) {
					hover( point );
					return;
				}
				if ( region || distanceBetween( dragStart, point ) >= dragThreshold ) {
					region = rectBetween( dragStart, point );
					overlay.requestDraw();
				}
			},
			onLeave: () => {
				if ( dragStart ) return;
				hovered = null;
				target = null;
				adjustedAt = null;
				remoteHover.clear();
				overlay.requestDraw();
			},
			onUp: () => {
				const finished = region;
				dragStart = null;
				region = null;
				overlay.requestDraw();
				if ( !finished ) return;
				ignoreNextClick = true;
				void captureRegion( finished );
			},
			onClick: () => {
				if ( interaction || remoteInteraction ) return;
				const clicked = clickedTarget();
				if ( ignoreNextClick ) ignoreNextClick = false;
				else if ( remote ) void captureRemote( remote );
				else if ( clicked ) void capture( clicked );
			}
		} );
		const releaseKeys = capturePageKeys( { host, shadowRoot }, handleKey );
		release = () => {
			stopPicking();
			releaseKeys();
		};
	};

	return { start, stop };
};
