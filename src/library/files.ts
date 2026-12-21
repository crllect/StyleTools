import type { ReadDataUrl } from "../shared/capture/storedCapture";
import { dataUrlOf } from "../shared/dataUrl";
import type { FolderPath } from "../shared/opfs";
import { readFile } from "../shared/opfs";
import type { LibraryEntry } from "./model";

const libraryFolder = "library";
const pendingFolder = "pending";

export const pendingRoot: FolderPath = [ pendingFolder ];

export const siteFolderOf = ( host: string ): FolderPath => [ libraryFolder, host ];

export const entryFolderOf = ( { host, id }: Pick<LibraryEntry, "host" | "id"> ): FolderPath => [
	libraryFolder,
	host,
	id
];

export const pendingFolderOf = ( tabId: number ): FolderPath => [ pendingFolder, String( tabId ) ];

export const dataUrlReaderOf = ( folder: FolderPath ): ReadDataUrl => async ( { path, type } ) => {
	const file = await readFile( folder, path ).catch( () => null );
	return file ? dataUrlOf( type, new Uint8Array( await file.arrayBuffer() ) ) : null;
};
