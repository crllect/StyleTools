import type { StoredFile } from "./capture/storedCapture";

export type FolderPath = readonly string[];

export type FileInfo = { path: string; size: number };

const missingErrors = new Set( [ "NotFoundError", "TypeMismatchError" ] );

const isMissing = ( error: unknown ) =>
	error instanceof DOMException && missingErrors.has( error.name );

const orNullWhenMissing = async <Value>( read: () => Promise<Value> ) => {
	try {
		return await read();
	} catch ( error ) {
		if ( isMissing( error ) ) return null;
		throw error;
	}
};

const pathParts = ( path: string ) => {
	const parts = path.split( "/" );
	return { folders: parts.slice( 0, -1 ), name: parts.at( -1 ) ?? "" };
};

const childrenOf = async ( folder: FileSystemDirectoryHandle ) => {
	const children: [ string, FileSystemHandle ][] = [];
	for await (
		const child of folder as unknown as AsyncIterable<[ string, FileSystemHandle ]>
	) {
		children.push( child );
	}
	return children;
};

const isFolder = ( handle: FileSystemHandle ): handle is FileSystemDirectoryHandle =>
	handle.kind === "directory";

const isFile = ( handle: FileSystemHandle ): handle is FileSystemFileHandle =>
	handle.kind === "file";

const openFolder = async ( path: FolderPath ) => {
	let folder = await navigator.storage.getDirectory();
	for ( const name of path ) folder = await folder.getDirectoryHandle( name, { create: true } );
	return folder;
};

export const folderAt = ( path: FolderPath ) =>
	orNullWhenMissing( async () => {
		let folder = await navigator.storage.getDirectory();
		for ( const name of path ) folder = await folder.getDirectoryHandle( name );
		return folder;
	} );

export const writeFile = async ( folder: FolderPath, { path, blob }: StoredFile ) => {
	const { folders, name } = pathParts( path );
	const parent = await openFolder( [ ...folder, ...folders ] );
	const writable = await ( await parent.getFileHandle( name, { create: true } ) )
		.createWritable();
	try {
		await writable.write( blob );
		await writable.close();
	} catch ( error ) {
		await writable.abort().catch( () => undefined );
		throw error;
	}
};

export const writeFiles = ( folder: FolderPath, files: StoredFile[] ) =>
	Promise.all( files.map( ( file ) => writeFile( folder, file ) ) );

export const readFile = async ( folder: FolderPath, path: string ) => {
	const { folders, name } = pathParts( path );
	const parent = await folderAt( [ ...folder, ...folders ] );
	return parent
		? orNullWhenMissing( async () => ( await parent.getFileHandle( name ) ).getFile() )
		: null;
};

export const readText = async ( folder: FolderPath, path: string ) =>
	( await readFile( folder, path ) )?.text() ?? null;

const filesIn = async (
	folder: FileSystemDirectoryHandle,
	prefix: string
): Promise<FileInfo[]> => {
	const found: FileInfo[] = [];
	for ( const [ name, handle ] of await childrenOf( folder ) ) {
		if ( isFile( handle ) ) {
			found.push( {
				path: `${prefix}${name}`,
				size: ( await handle.getFile() ).size
			} );
		} else if ( isFolder( handle ) ) {
			found.push( ...await filesIn( handle, `${prefix}${name}/` ) );
		}
	}
	return found;
};

export const listFiles = async ( path: FolderPath ) => {
	const folder = await folderAt( path );
	return folder ? filesIn( folder, "" ) : [];
};

export const listFolders = async ( path: FolderPath ) => {
	const folder = await folderAt( path );
	return folder
		? ( await childrenOf( folder ) ).flatMap( ( [ name, handle ] ) =>
			isFolder( handle ) ? [ name ] : []
		)
		: [];
};

export const removeAt = async ( folder: FolderPath, path: string ) => {
	const { folders, name } = pathParts( path );
	const parent = await folderAt( [ ...folder, ...folders ] );
	if ( parent ) await orNullWhenMissing( () => parent.removeEntry( name, { recursive: true } ) );
};

export const removeFolder = ( path: FolderPath ) =>
	removeAt( path.slice( 0, -1 ), path.at( -1 ) ?? "" );

export const replaceFiles = async ( folder: FolderPath, files: StoredFile[] ) => {
	await writeFiles( folder, files );
	const kept = new Set( files.map( ( { path } ) => path ) );
	const stale = ( await listFiles( folder ) ).filter( ( { path } ) => !kept.has( path ) );
	await Promise.all( stale.map( ( { path } ) => removeAt( folder, path ) ) );
};
