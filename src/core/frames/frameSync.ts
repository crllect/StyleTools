import type { FrameState } from "../../shared/frames/frames";
import { idleFrameState } from "../../shared/frames/frames";
import { sendRequest } from "../../shared/protocol";

export const createFrameSync = () => {
	let state: FrameState = idleFrameState;
	let published: Promise<void> | null = null;

	const publish = () => {
		published ??= Promise.resolve().then( async () => {
			published = null;
			await sendRequest( { type: "frameStateChanged", state } );
		} );
		return published;
	};

	return {
		share: ( change: Partial<FrameState> ) => {
			state = { ...state, ...change };
			return publish();
		},
		current: () => state
	};
};
