import { isRecord } from "../shared/persistenceProtocol";
import { queuedRuns } from "./queue";

const keyFor = ( tabId: number ) => `frameScripts:${tabId}`;
const inOrder = queuedRuns();

const storedFrameScripts = async ( tabId: number ) => {
	const key = keyFor( tabId );
	const stored: unknown = ( await chrome.storage.session.get( key ) )[key];
	const entries = isRecord( stored ) ? Object.entries( stored ) : [];
	return new Map(
		entries.flatMap( ( [ frameId, scriptable ] ) =>
			typeof scriptable === "boolean" ? [ [ Number( frameId ), scriptable ] as const ] : []
		)
	);
};

const readFrameScripts = ( tabId: number ) => inOrder( () => storedFrameScripts( tabId ) );

export const rememberFrameScripts = ( tabId: number, frameId: number, scriptable: boolean ) =>
	inOrder( async () => {
		const known = await storedFrameScripts( tabId );
		known.set( frameId, scriptable );
		await chrome.storage.session.set( { [keyFor( tabId )]: Object.fromEntries( known ) } );
	} );

export const forgetFrameScripts = ( tabId: number ) =>
	inOrder( () => chrome.storage.session.remove( keyFor( tabId ) ) );

export const runsScripts = async ( tabId: number, frameId: number ) => {
	if ( frameId === 0 ) return true;
	return ( await readFrameScripts( tabId ) ).get( frameId ) ?? null;
};
