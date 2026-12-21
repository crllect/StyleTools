import { defaultMotionState } from "../../shared/motion/timeScaleProtocol";
import type { ClaimedState, ToolStates } from "../../shared/persistenceProtocol";
import { handoffKey, isRecord, restoredFrom } from "../../shared/persistenceProtocol";
import { isDevtoolsSessionLive } from "../devtoolsSessions";
import { applyMotionState, installTimeScale } from "../timeScale";

type PersistedTab = { toolStates: ToolStates; documentStartTime: number; persistent: boolean };

type Arrival = { startTime: number } | "denied" | "timedOut";

const contentScriptFile = "content.js";
const firstPollMs = 1;
const slowestPollMs = 50;
const newDocumentTimeoutMs = 15_000;
const accessDenied = /Cannot access|must request permission/;
const resumingTabs = new Set<number>();

const keyFor = ( tabId: number ) => `persist:${tabId}`;

const pause = ( milliseconds: number ) =>
	new Promise( ( resolve ) => setTimeout( resolve, milliseconds ) );

const isPersistedTab = ( value: unknown ): value is PersistedTab =>
	isRecord( value )
	&& isRecord( value.toolStates )
	&& typeof value.documentStartTime === "number"
	&& typeof value.persistent === "boolean";

const read = async ( tabId: number ) => {
	const stored = await chrome.storage.session.get( keyFor( tabId ) );
	const record: unknown = stored[keyFor( tabId )];
	return isPersistedTab( record ) ? record : null;
};

const write = ( tabId: number, record: PersistedTab ) =>
	chrome.storage.session.set( { [keyFor( tabId )]: record } );

const forget = ( tabId: number ) => chrome.storage.session.remove( keyFor( tabId ) );

const documentStartTimeOf = async ( tabId: number ) => {
	const [ injection ] = await chrome.scripting.executeScript( {
		target: { tabId },
		world: "MAIN",
		injectImmediately: true,
		func: () => performance.timeOrigin
	} );
	return injection?.result ?? null;
};

const waitForNewDocument = async ( tabId: number, previousStartTime: number ): Promise<Arrival> => {
	const deadline = Date.now() + newDocumentTimeoutMs;
	let pollMs = firstPollMs;
	while ( Date.now() < deadline ) {
		try {
			const startTime = await documentStartTimeOf( tabId );
			if ( startTime !== null && startTime !== previousStartTime ) return { startTime };
		} catch ( error ) {
			if ( accessDenied.test( String( error ) ) ) return "denied";
		}
		await pause( pollMs );
		pollMs = Math.min( slowestPollMs, pollMs * 2 );
	}
	return "timedOut";
};

const hookMainWorld = async ( tabId: number, { toolStates }: PersistedTab ) => {
	const motion = restoredFrom( toolStates.Motion, defaultMotionState );
	await installTimeScale( tabId, 0 );
	if ( motion.scripted && motion.rate !== 1 ) await applyMotionState( tabId, motion );
};

const reopenWithHandoff = async ( tabId: number, { toolStates, persistent }: PersistedTab ) => {
	const handoff: ClaimedState = {
		toolStates,
		persistent,
		shown: await isDevtoolsSessionLive( tabId )
	};
	await chrome.scripting.executeScript( {
		target: { tabId },
		injectImmediately: true,
		args: [ handoffKey, JSON.stringify( handoff ) ],
		func: ( key: string, serialized: string ) => {
			Reflect.set( window, key, serialized );
		}
	} );
	await chrome.scripting.executeScript( {
		target: { tabId },
		injectImmediately: true,
		files: [ contentScriptFile ]
	} );
};

const hookAndReopen = async ( tabId: number, record: PersistedTab, startTime: number ) => {
	if ( record.persistent ) await write( tabId, { ...record, documentStartTime: startTime } );
	else await forget( tabId );
	await Promise.all( [ hookMainWorld( tabId, record ), reopenWithHandoff( tabId, record ) ] );
};

export const resumeAfterNavigation = async ( tabId: number ) => {
	const record = await read( tabId );
	if ( !record || resumingTabs.has( tabId ) ) return;
	resumingTabs.add( tabId );
	try {
		const arrival = await waitForNewDocument( tabId, record.documentStartTime );
		if ( typeof arrival === "object" ) await hookAndReopen( tabId, record, arrival.startTime );
		if ( arrival === "denied" ) await forget( tabId );
	} catch {
		await forget( tabId );
	} finally {
		resumingTabs.delete( tabId );
	}
};

export const persistState = async (
	tabId: number,
	toolStates: ToolStates,
	documentStartTime: number
) => {
	await write( tabId, { toolStates, documentStartTime, persistent: true } );
	return true;
};

export const forgetState = async ( tabId: number ) => {
	await forget( tabId );
	return true;
};

export const claimState = async (
	tabId: number,
	documentStartTime: number
): Promise<ClaimedState | null> => {
	const record = await read( tabId );
	if ( !record || record.documentStartTime === documentStartTime ) return null;
	if ( record.persistent ) await write( tabId, { ...record, documentStartTime } );
	else await forget( tabId );
	return { toolStates: record.toolStates, persistent: record.persistent, shown: true };
};

export const keepsChanges = async ( tabId: number ) => ( await read( tabId ) )?.persistent ?? false;

export const resumeFromBootstrap = async ( tabId: number, documentStartTime: number ) => {
	const record = await read( tabId );
	if ( !record || record.documentStartTime === documentStartTime || resumingTabs.has( tabId ) ) {
		return false;
	}
	resumingTabs.add( tabId );
	try {
		await hookAndReopen( tabId, record, documentStartTime );
	} catch {
		await forget( tabId );
	} finally {
		resumingTabs.delete( tabId );
	}
	return true;
};
