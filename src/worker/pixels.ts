import type { PixelEdges } from "../shared/color/pixels";
import { valuesPerSegment } from "../shared/color/pixels";
import { pixelsOf } from "./images";
import { instantiateWasm, lazily } from "./wasm";

type PixelEngine = {
	memory: WebAssembly.Memory;
	prepare: ( width: number, height: number, segmentCapacity: number ) => number;
	segmentsPointer: () => number;
	detectEdges: ( threshold: number, minimumRun: number ) => number;
};

const segmentCapacity = 100_000;
const edgeThreshold = 24;
const minimumRun = 4;
const bytesPerPixel = 4;

const loadEngine = lazily( () => instantiateWasm<PixelEngine>( "pixels.wasm" ) );

export const findPixelEdges = async ( dataUrl: string ): Promise<PixelEdges> => {
	const [ image, engine ] = await Promise.all( [ pixelsOf( dataUrl ), loadEngine() ] );
	const pointer = engine.prepare( image.width, image.height, segmentCapacity );
	new Uint8Array( engine.memory.buffer, pointer, image.width * image.height * bytesPerPixel )
		.set( image.data );
	const count = engine.detectEdges( edgeThreshold, minimumRun );
	return {
		width: image.width,
		height: image.height,
		segments: [
			...new Int32Array(
				engine.memory.buffer,
				engine.segmentsPointer(),
				count * valuesPerSegment
			)
		]
	};
};
