import type { TracedCall } from "../../../shared/motion/motionSources";
import { sendRequest } from "../../../shared/protocol";
import type { MotionRecording } from "./motionRecording";
import { recordMotion } from "./motionRecording";
import { motionSourcesOf } from "./motionSources";

type Progress = ( elapsedMs: number ) => void;

const tracedCalls = async ( action: "start" | "stop" ): Promise<TracedCall[]> => {
	try {
		return await sendRequest( { type: "motionTrace", action } ) ?? [];
	} catch {
		return [];
	}
};

export const recordWithCalls = async ( element: Element, onProgress: Progress = () => {} ) => {
	await tracedCalls( "start" );
	let recording: MotionRecording | null = null;
	let calls: TracedCall[] = [];
	try {
		recording = await recordMotion( element, { onProgress } );
	} finally {
		calls = await tracedCalls( "stop" );
	}
	return { recording, calls: recording ? calls : [] };
};

export const recordWithSources = async ( element: Element, onProgress: Progress = () => {} ) => {
	const { recording, calls } = await recordWithCalls( element, onProgress );
	return { recording, sources: recording ? await motionSourcesOf( calls ) : [] };
};
