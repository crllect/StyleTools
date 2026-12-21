import { inFrame } from "../../shared/changes";
import type { ChangeSource } from "../page/changeSources";
import { createRevertBatches } from "../page/changeSources";
import type { FrameClient } from "./frameClient";
import { askFrame, withTimeout } from "./frameClient";

const frameChangesTimeoutMs = 1000;

export const frameChanges = (
	frames: FrameClient,
	onReverted: ( token: string ) => Promise<unknown>
): ChangeSource => {
	const queueRevert = createRevertBatches( async ( token, ids ) => {
		const reverted = await withTimeout(
			askFrame<"revertChanges">( token, { kind: "revertChanges", ids } ),
			frameChangesTimeoutMs
		)
			.then( () => true, () => false );
		if ( reverted ) await onReverted( token );
	} );

	return async () => {
		const known = await frames.allFrames();
		const answers = await Promise.all(
			known.map( ( { token } ) =>
				withTimeout(
					askFrame<"changes">( token, { kind: "changes" } ),
					frameChangesTimeoutMs
				)
			)
		);
		return known.flatMap( ( { token, label }, index ) =>
			( answers[index] ?? [] ).map( ( change ) => ( {
				change: inFrame( change, token, label ),
				revert: () => queueRevert( token, change.id )
			} ) )
		);
	};
};
