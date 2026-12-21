export const motionTraceMarker = "data-st-motion-trace";

export type TracedCall = { kind: string; stack: string; count: number };

export type SourceFrame = {
	functionName: string;
	url: string;
	line: number;
	column: number;
	original: { source: string; line: number; column: number } | null;
};

export type MotionSource = {
	kinds: string[];
	count: number;
	frames: SourceFrame[];
	snippet: { file: string; firstLine: number; focusLine: number; text: string } | null;
};

export const maxTracedCalls = 200;
const maxStackLength = 8000;

const isTracedCall = ( value: unknown ): value is TracedCall =>
	typeof value === "object"
	&& value !== null
	&& "kind" in value
	&& "stack" in value
	&& "count" in value
	&& typeof value.kind === "string"
	&& value.kind.length <= maxStackLength
	&& typeof value.stack === "string"
	&& value.stack.length <= maxStackLength
	&& Number.isSafeInteger( value.count );

export const isTracedCalls = ( value: unknown ): value is TracedCall[] =>
	Array.isArray( value ) && value.length <= maxTracedCalls && value.every( isTracedCall );
