import { latestIndexAt } from "./recordingTracks";

export type CanvasFrame = { time: number; blob: Blob };

type CanvasSurface =
	| { kind: "2d"; context: CanvasRenderingContext2D; original: ImageBitmap | null }
	| {
		kind: "background";
		gl: WebGLRenderingContext | WebGL2RenderingContext | null;
		background: string;
		size: string;
	}
	| { kind: "none" };

type Decoding = {
	bitmaps: Map<number, ImageBitmap>;
	pending: Set<number>;
	wanted: number;
};

const maxEncodes = 2;
const decodedFramesKept = 12;
const encoding: ImageEncodeOptions = { type: "image/webp", quality: 0.9 };

const sameBytes = async ( first: Blob, second: Blob ) => {
	if ( first.size !== second.size ) return false;
	const [ firstBytes, secondBytes ] = await Promise.all( [
		first.arrayBuffer(),
		second.arrayBuffer()
	] );
	const left = new Uint8Array( firstBytes );
	const right = new Uint8Array( secondBytes );
	return left.every( ( byte, index ) => byte === right[index] );
};

const sizeOf = ( canvas: HTMLCanvasElement ) => {
	const width = Math.max(
		Math.round(
			Math.min( canvas.width, Math.max( canvas.clientWidth, 1 ) * devicePixelRatio )
		),
		1
	);
	return { width, height: Math.max( Math.round( ( width / canvas.width ) * canvas.height ), 1 ) };
};

const compress = async ( canvas: HTMLCanvasElement ) => {
	const { width, height } = sizeOf( canvas );
	const bitmap = await createImageBitmap( canvas, { resizeWidth: width, resizeHeight: height } );
	try {
		const scratch = new OffscreenCanvas( bitmap.width, bitmap.height );
		scratch.getContext( "2d" )?.drawImage( bitmap, 0, 0 );
		return await scratch.convertToBlob( encoding );
	} finally {
		bitmap.close();
	}
};

export type CanvasFrames = ReadonlyMap<HTMLCanvasElement, CanvasFrame[]>;

export const createCanvasRecorder = () => {
	let frames = new Map<HTMLCanvasElement, CanvasFrame[]>();
	const busy = new Set<HTMLCanvasElement>();
	const unreadable = new WeakSet<HTMLCanvasElement>();
	let rotation = 0;

	const take = async ( canvas: HTMLCanvasElement, time: number ) => {
		const recording = frames;
		busy.add( canvas );
		try {
			const blob = await compress( canvas );
			const list = recording.get( canvas ) ?? [];
			const previous = list.at( -1 );
			if ( previous && await sameBytes( previous.blob, blob ) ) return;
			list.push( { time, blob } );
			recording.set( canvas, list );
		} catch {
			unreadable.add( canvas );
		} finally {
			busy.delete( canvas );
		}
	};

	const sample = ( time: number, canvases: HTMLCanvasElement[] ) => {
		const count = canvases.length;
		for ( let offset = 0; offset < count && busy.size < maxEncodes; offset++ ) {
			const canvas = canvases[( rotation + offset ) % count];
			if ( !canvas || busy.has( canvas ) || unreadable.has( canvas ) ) continue;
			void take( canvas, time );
		}
		rotation = count > 0 ? ( rotation + 1 ) % count : 0;
	};

	return {
		sample,
		frames: (): CanvasFrames => frames,
		clear: () => {
			frames = new Map();
			rotation = 0;
		}
	};
};

export const createCanvasPlayer = ( frames: CanvasFrames, drawsCanvases: boolean ) => {
	const surfaces = new Map<HTMLCanvasElement, CanvasSurface>();
	const decodings = new Map<HTMLCanvasElement, Decoding>();
	const frameUrls = new Map<Blob, string>();

	const surfaceOf = ( canvas: HTMLCanvasElement ): CanvasSurface => {
		const known = surfaces.get( canvas );
		if ( known ) return known;
		const context2d = drawsCanvases ? canvas.getContext( "2d" ) : null;
		const gl = drawsCanvases && !context2d
			? canvas.getContext( "webgl2" ) ?? canvas.getContext( "webgl" )
			: null;
		const surface: CanvasSurface = context2d
			? { kind: "2d", context: context2d, original: null }
			: gl || !drawsCanvases
			? {
				kind: "background",
				gl,
				background: canvas.style.backgroundImage,
				size: canvas.style.backgroundSize
			}
			: { kind: "none" };
		if ( surface.kind === "2d" ) {
			void createImageBitmap( canvas ).then( ( bitmap ) => {
				surface.original = bitmap;
			}, () => null );
		}
		surfaces.set( canvas, surface );
		return surface;
	};

	const decodingOf = ( canvas: HTMLCanvasElement ) => {
		const known = decodings.get( canvas );
		if ( known ) return known;
		const created: Decoding = { bitmaps: new Map(), pending: new Set(), wanted: -1 };
		decodings.set( canvas, created );
		return created;
	};

	const keep = ( decoding: Decoding, index: number, bitmap: ImageBitmap ) => {
		decoding.bitmaps.delete( index );
		decoding.bitmaps.set( index, bitmap );
		for ( const [ oldest, evicted ] of decoding.bitmaps ) {
			if ( decoding.bitmaps.size <= decodedFramesKept ) break;
			decoding.bitmaps.delete( oldest );
			evicted.close();
		}
	};

	const paint = ( canvas: HTMLCanvasElement, bitmap: ImageBitmap ) => {
		const surface = surfaceOf( canvas );
		if ( surface.kind !== "2d" ) return;
		surface.context.clearRect( 0, 0, canvas.width, canvas.height );
		surface.context.drawImage( bitmap, 0, 0, canvas.width, canvas.height );
	};

	const decode = ( canvas: HTMLCanvasElement, decoding: Decoding, index: number ) => {
		const frame = frames.get( canvas )?.[index];
		if ( !frame || decoding.bitmaps.has( index ) || decoding.pending.has( index ) ) return;
		decoding.pending.add( index );
		void createImageBitmap( frame.blob ).then( ( bitmap ) => {
			decoding.pending.delete( index );
			if ( decodings.get( canvas ) !== decoding ) {
				bitmap.close();
				return;
			}
			keep( decoding, index, bitmap );
			if ( decoding.wanted === index ) paint( canvas, bitmap );
		}, () => decoding.pending.delete( index ) );
	};

	const nearestDecoded = ( decoding: Decoding, index: number ) => {
		let nearest: ImageBitmap | null = null;
		let distance = Infinity;
		for ( const [ decodedIndex, bitmap ] of decoding.bitmaps ) {
			if ( Math.abs( decodedIndex - index ) >= distance ) continue;
			distance = Math.abs( decodedIndex - index );
			nearest = bitmap;
		}
		return nearest;
	};

	const show2d = ( canvas: HTMLCanvasElement, index: number ) => {
		const decoding = decodingOf( canvas );
		if ( decoding.wanted === index && decoding.bitmaps.has( index ) ) return;
		decoding.wanted = index;
		const exact = decoding.bitmaps.get( index );
		if ( exact ) {
			keep( decoding, index, exact );
			paint( canvas, exact );
		} else {
			const nearest = nearestDecoded( decoding, index );
			if ( nearest ) paint( canvas, nearest );
			decode( canvas, decoding, index );
		}
		decode( canvas, decoding, index + 1 );
		decode( canvas, decoding, index - 1 );
	};

	const urlOf = ( blob: Blob ) => {
		const known = frameUrls.get( blob );
		if ( known ) return known;
		const url = URL.createObjectURL( blob );
		frameUrls.set( blob, url );
		return url;
	};

	const showBackground = (
		canvas: HTMLCanvasElement,
		gl: WebGLRenderingContext | WebGL2RenderingContext | null,
		frame: CanvasFrame
	) => {
		gl?.clearColor( 0, 0, 0, 0 );
		gl?.clear( gl.COLOR_BUFFER_BIT );
		canvas.style.backgroundImage = `url("${urlOf( frame.blob )}")`;
		canvas.style.backgroundSize = "100% 100%";
	};

	const show = ( position: number ) => {
		for ( const [ canvas, list ] of frames ) {
			if ( !canvas.isConnected || list.length === 0 ) continue;
			const index = Math.max( latestIndexAt( list, position ), 0 );
			const frame = list[index];
			if ( !frame ) continue;
			const surface = surfaceOf( canvas );
			if ( surface.kind === "2d" ) show2d( canvas, index );
			if ( surface.kind === "background" ) showBackground( canvas, surface.gl, frame );
		}
	};

	const restore = () => {
		for ( const [ canvas, surface ] of surfaces ) {
			if ( surface.kind === "2d" && surface.original ) {
				surface.context.clearRect( 0, 0, canvas.width, canvas.height );
				surface.context.drawImage( surface.original, 0, 0, canvas.width, canvas.height );
				surface.original.close();
			}
			if ( surface.kind === "background" ) {
				canvas.style.backgroundImage = surface.background;
				canvas.style.backgroundSize = surface.size;
			}
		}
		surfaces.clear();
		for ( const decoding of decodings.values() ) {
			decoding.bitmaps.forEach( ( bitmap ) => bitmap.close() );
		}
		decodings.clear();
		frameUrls.forEach( ( url ) => URL.revokeObjectURL( url ) );
		frameUrls.clear();
	};

	return { show, restore };
};
