import type { ColorDescription, Contrast, Rgb } from "./color/colorProtocol";
import type { PixelEdges } from "./color/pixels";
import { isFiniteNumber } from "./validate";

type Job<Request, Response> = { request: Request; response: Response };

export type PixelRegion = { left: number; top: number; width: number; height: number };

export type PixelComparison = {
	width: number;
	height: number;
	changed: number;
	regions: PixelRegion[];
	image: ImageBitmap;
};

export type EngineJobs = {
	describeColors: Job<{ colors: Rgb[] }, ColorDescription[]>;
	clusterColors: Job<{ colors: Rgb[]; threshold: number }, number[]>;
	measureContrast: Job<{ text: Rgb; background: Rgb }, Contrast>;
	pixelEdges: Job<{ image: string }, PixelEdges>;
	shrinkImage: Job<{ image: string; width: number; quality: number }, string>;
	pixelDiff: Job<{ before: Blob; after: Blob }, PixelComparison>;
};

export type EngineJobName = keyof EngineJobs;

export type EngineRequestOf<Name extends EngineJobName> = EngineJobs[Name]["request"];

export type EngineResponseOf<Name extends EngineJobName> = EngineJobs[Name]["response"];

export type EngineCall = {
	[Name in EngineJobName]: { id: number; job: Name; request: EngineRequestOf<Name> };
}[EngineJobName];

export type EngineReply = { id: number; result: unknown } | { id: number; error: string };

export const enginePortName = "engineHost";

export const engineScript = "worker/engine.js";

export const maxEngineColors = 8192;

const isChannel = ( value: unknown ) => isFiniteNumber( value ) && value >= 0 && value <= 255;

export const isRgb = ( value: unknown ): value is Rgb =>
	Array.isArray( value ) && value.length === 3 && value.every( isChannel );

export const isRgbList = ( value: unknown ): value is Rgb[] =>
	Array.isArray( value ) && value.length <= maxEngineColors && value.every( isRgb );

export const errorText = ( error: unknown ) =>
	error instanceof Error ? error.message : String( error );
