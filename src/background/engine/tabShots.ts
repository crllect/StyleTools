import { queuedRuns } from "../queue";

const shotGapMs = 510;
const shotAttempts = 3;
const quotaError = /MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND/;

const inTurn = queuedRuns();
let lastShotAt = 0;

const pause = ( milliseconds: number ) =>
	new Promise( ( resolve ) => setTimeout( resolve, milliseconds ) );

const shoot = async (
	windowId: number,
	options: chrome.extensionTypes.ImageDetails,
	attemptsLeft: number
): Promise<string> => {
	const waitMs = lastShotAt + shotGapMs - Date.now();
	if ( waitMs > 0 ) await pause( waitMs );
	lastShotAt = Date.now();
	try {
		return await chrome.tabs.captureVisibleTab( windowId, options );
	} catch ( error ) {
		if ( attemptsLeft > 1 && quotaError.test( String( error ) ) ) {
			return shoot( windowId, options, attemptsLeft - 1 );
		}
		throw error;
	}
};

export const captureTab = ( windowId: number, options: chrome.extensionTypes.ImageDetails ) =>
	inTurn( () => shoot( windowId, options, shotAttempts ) );
