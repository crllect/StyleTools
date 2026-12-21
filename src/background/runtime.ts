import type { RuntimeQueries, RuntimeQueryOf, RuntimeQueryType } from "../shared/protocol";
import { showLayer } from "./activation";

const startAttempts = 20;
const startPollMs = 100;

const pause = ( milliseconds: number ) =>
	new Promise( ( resolve ) => setTimeout( resolve, milliseconds ) );

export const peekRuntime = async <Type extends RuntimeQueryType>(
	tabId: number,
	query: RuntimeQueryOf<Type>
): Promise<RuntimeQueries[Type]["response"] | null> => {
	try {
		return await chrome.tabs.sendMessage( tabId, query, { frameId: 0 } ) ?? null;
	} catch {
		return null;
	}
};

export const queryRuntime = async <Type extends RuntimeQueryType>(
	tabId: number,
	query: RuntimeQueryOf<Type>
) => {
	const answer = await peekRuntime( tabId, query );
	if ( answer !== null || !await showLayer( tabId ) ) return answer;
	for ( let attempt = 0; attempt < startAttempts; attempt++ ) {
		await pause( startPollMs );
		const retried = await peekRuntime( tabId, query );
		if ( retried !== null ) return retried;
	}
	return null;
};
