import type { ClaimedState, ToolStates } from "../../shared/persistenceProtocol";
import { handoffKey, isRecord } from "../../shared/persistenceProtocol";
import { sendRequest } from "../../shared/protocol";

const saveIntervalMs = 1000;

const isClaimedState = ( value: unknown ): value is ClaimedState =>
	isRecord( value )
	&& isRecord( value.toolStates )
	&& typeof value.persistent === "boolean"
	&& typeof value.shown === "boolean";

const parseHandoff = ( serialized: unknown ) => {
	if ( typeof serialized !== "string" ) return null;
	try {
		const handoff: unknown = JSON.parse( serialized );
		return isClaimedState( handoff ) ? handoff : null;
	} catch {
		return null;
	}
};

const takeHandoff = () => {
	const serialized: unknown = Reflect.get( window, handoffKey );
	Reflect.deleteProperty( window, handoffKey );
	return parseHandoff( serialized );
};

export const createPersistence = () => {
	let collectStates: () => ToolStates = () => ( {} );
	let lastSaved = "";
	let saveTimer: ReturnType<typeof setInterval> | null = null;
	const documentStartTime = performance.timeOrigin;

	const save = () => {
		const toolStates = collectStates();
		const serialized = JSON.stringify( toolStates );
		if ( serialized === lastSaved ) return;
		lastSaved = serialized;
		void sendRequest( { type: "persistState", toolStates, documentStartTime } );
	};

	const setEnabled = ( enabled: boolean ) => {
		if ( saveTimer !== null ) clearInterval( saveTimer );
		saveTimer = null;
		lastSaved = "";
		if ( !enabled ) {
			void sendRequest( { type: "forgetState" } );
			return;
		}
		save();
		saveTimer = setInterval( save, saveIntervalMs );
	};

	return {
		claim: async () =>
			takeHandoff() ?? await sendRequest( { type: "claimState", documentStartTime } ),
		collectFrom: ( collect: () => ToolStates ) => collectStates = collect,
		setEnabled,
		isEnabled: () => saveTimer !== null
	};
};
