import type { ColorDescription, Contrast, Rgb } from "../shared/color/colorProtocol";
import { instantiateWasm, lazily } from "./wasm";

type ColorEngine = {
	memory: WebAssembly.Memory;
	rgbPointer: () => number;
	resultPointer: () => number;
	capacity: () => number;
	describeColors: ( count: number ) => void;
	clusterColors: ( count: number, threshold: number ) => number;
	wcagContrast: ( ...channels: number[] ) => number;
	apcaContrast: ( ...channels: number[] ) => number;
};

const channelsPerColor = 3;
const valuesPerResult = 6;
const representativeSlot = 3;

const loadEngine = lazily( () => instantiateWasm<ColorEngine>( "color.wasm" ) );

const writeColors = ( engine: ColorEngine, colors: Rgb[] ) => {
	const batch = colors.slice( 0, engine.capacity() );
	new Float64Array( engine.memory.buffer, engine.rgbPointer(), batch.length * channelsPerColor )
		.set( batch.flat() );
	return batch.length;
};

const resultReader = ( engine: ColorEngine, count: number ) => {
	const results = new Float64Array(
		engine.memory.buffer,
		engine.resultPointer(),
		count * valuesPerResult
	);
	return ( color: number, slot: number ) => results[color * valuesPerResult + slot] ?? 0;
};

export const describeColors = async ( colors: Rgb[] ): Promise<ColorDescription[]> => {
	const engine = await loadEngine();
	const count = writeColors( engine, colors );
	engine.describeColors( count );
	const result = resultReader( engine, count );
	return Array.from( { length: count }, ( _unused, color ) => ( {
		oklch: {
			lightness: result( color, 0 ),
			chroma: result( color, 1 ),
			hue: result( color, 2 )
		},
		hsl: {
			hue: result( color, 3 ),
			saturation: result( color, 4 ),
			lightness: result( color, 5 )
		}
	} ) );
};

export const clusterColors = async ( colors: Rgb[], threshold: number ) => {
	const engine = await loadEngine();
	const count = writeColors( engine, colors );
	engine.clusterColors( count, threshold );
	const result = resultReader( engine, count );
	return Array.from(
		{ length: count },
		( _unused, color ) => result( color, representativeSlot )
	);
};

export const measureContrast = async ( text: Rgb, background: Rgb ): Promise<Contrast> => {
	const engine = await loadEngine();
	return {
		wcag: engine.wcagContrast( ...text, ...background ),
		apca: engine.apcaContrast( ...text, ...background )
	};
};
