import { pendingFolderOf, pendingRoot } from "../../library/files";
import type { StoredFile } from "../../shared/capture/storedCapture";
import { listFolders, removeFolder, replaceFiles } from "../../shared/opfs";
import { queuedRuns } from "../queue";

const runsByTab = new Map<number, ReturnType<typeof queuedRuns>>();

export const inTabOrder = <Result>( tabId: number, task: () => Promise<Result> ) => {
	const run = runsByTab.get( tabId ) ?? queuedRuns();
	runsByTab.set( tabId, run );
	return run( task );
};

export const keepPendingFiles = ( tabId: number, files: StoredFile[] ) =>
	replaceFiles( pendingFolderOf( tabId ), files );

export const forgetPendingFiles = ( tabId: number ) => removeFolder( pendingFolderOf( tabId ) );

export const sweepPendingFiles = async ( isKept: ( tabId: number ) => Promise<boolean> ) => {
	for ( const name of await listFolders( pendingRoot ) ) {
		const tabId = Number( name );
		if ( !Number.isInteger( tabId ) || !await isKept( tabId ) ) {
			await removeFolder( [ ...pendingRoot, name ] );
		}
	}
};
