import type { ComponentState } from "../../shared/capture/components";
import type { NodeSource } from "../../shared/frames/frameQueries";
import type { FrameMove } from "../../shared/frames/frames";
import type { ElementProperties } from "../../shared/properties";
import { sendRequest } from "../../shared/protocol";
import { askFrame } from "./frameClient";

export const describeRemote = (
	token: string,
	source: NodeSource,
	move: FrameMove,
	{ state = null, waitsForVariables = false }: {
		state?: ComponentState | null;
		waitsForVariables?: boolean;
	} = {}
) => askFrame( token, { kind: "describeNode", source, move, state, waitsForVariables } );

export const reportSelection = ( selection: ElementProperties | null ) =>
	void sendRequest( { type: "selectionChanged", selection } );
