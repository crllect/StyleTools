import { createElement } from "../../ui/dom";

export type ViewportSize = { width: number; height: number };

export type OverlayLayer = ( context: CanvasRenderingContext2D, viewport: ViewportSize ) => void;

export type Overlay = ReturnType<typeof createOverlay>;

export const createOverlay = () => {
	const canvas = createElement( "canvas", { class: "overlay" } );
	const context = canvas.getContext( "2d" );
	const layers = new Map<string, OverlayLayer>();
	let pendingFrame: number | null = null;

	const matchCanvasToViewport = ( viewport: ViewportSize ) => {
		const pixelWidth = Math.round( viewport.width * window.devicePixelRatio );
		const pixelHeight = Math.round( viewport.height * window.devicePixelRatio );
		if ( canvas.width !== pixelWidth ) canvas.width = pixelWidth;
		if ( canvas.height !== pixelHeight ) canvas.height = pixelHeight;
	};

	const draw = () => {
		pendingFrame = null;
		if ( !context || !canvas.isConnected ) return;
		const viewport = { width: canvas.clientWidth, height: canvas.clientHeight };
		matchCanvasToViewport( viewport );
		context.setTransform( window.devicePixelRatio, 0, 0, window.devicePixelRatio, 0, 0 );
		context.clearRect( 0, 0, viewport.width, viewport.height );
		for ( const drawLayer of layers.values() ) {
			context.save();
			drawLayer( context, viewport );
			context.restore();
		}
	};

	const requestDraw = () => {
		pendingFrame ??= requestAnimationFrame( draw );
	};

	const setLayer = ( name: string, layer: OverlayLayer ) => {
		layers.set( name, layer );
		requestDraw();
	};

	const removeLayer = ( name: string ) => {
		layers.delete( name );
		requestDraw();
	};

	const start = () => {
		window.addEventListener( "scroll", requestDraw, { capture: true, passive: true } );
		window.addEventListener( "resize", requestDraw );
		requestDraw();
	};

	const stop = () => {
		window.removeEventListener( "scroll", requestDraw, { capture: true } );
		window.removeEventListener( "resize", requestDraw );
	};

	return { canvas, setLayer, removeLayer, requestDraw, start, stop };
};
