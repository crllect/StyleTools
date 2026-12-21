import { isRecord } from "../shared/persistenceProtocol";
import { queuedRuns } from "./queue";

const keyFor = ( tabId: number ) => `frameIds:${tabId}`;
const inOrder = queuedRuns();

const readFrameIds = async ( tabId: number ) => {
	const key = keyFor( tabId );
	const stored: unknown = ( await chrome.storage.session.get( key ) )[key];
	const entries = isRecord( stored ) ? Object.entries( stored ) : [];
	return new Map(
		entries.flatMap( ( [ token, frameId ] ) =>
			Number.isSafeInteger( frameId ) ? [ [ token, Number( frameId ) ] as const ] : []
		)
	);
};

export const rememberFrame = ( tabId: number, frameId: number, token: string ) =>
	inOrder( async () => {
		const known = [ ...await readFrameIds( tabId ) ].filter( ( [ , id ] ) => id !== frameId );
		await chrome.storage.session.set( {
			[keyFor( tabId )]: Object.fromEntries( [ ...known, [ token, frameId ] ] )
		} );
	} );

export const frameIdOfToken = async ( tabId: number, token: string ) =>
	( await readFrameIds( tabId ) ).get( token ) ?? null;

export const tokenOfFrameId = async ( tabId: number, frameId: number ) =>
	[ ...await readFrameIds( tabId ) ].find( ( [ , id ] ) => id === frameId )?.[0] ?? null;

export const forgetFrameIds = ( tabId: number ) =>
	inOrder( () => chrome.storage.session.remove( keyFor( tabId ) ) );
