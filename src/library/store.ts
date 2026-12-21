import { assetPath } from "../shared/capture/components";
import type { PageAsset, StoredPage } from "../shared/capture/pageCapture";
import { assetNamesIn, inlineAssets } from "../shared/capture/pageCapture";
import type { FileRef } from "../shared/capture/storedCapture";
import { readFile, readText, removeFolder, writeFiles } from "../shared/opfs";
import { contentFile, entryRecordOf, joinContent, snapshotFile } from "./content";
import { dataUrlReaderOf, entryFolderOf, siteFolderOf } from "./files";
import type { EntryContent, LibraryEntry, NewEntry, StoredContent } from "./model";

const databaseName = "styletools-library-index";
const databaseVersion = 1;
const entryStore = "entries";
const siteIndex = "site";

let openingDatabase: Promise<IDBDatabase> | null = null;

const requestResult = <Result>( request: IDBRequest<Result> ) =>
	new Promise<Result>( ( resolve, reject ) => {
		request.addEventListener( "success", () => resolve( request.result ) );
		request.addEventListener( "error", () => reject( request.error ) );
	} );

const openDatabase = () =>
	openingDatabase ??= new Promise<IDBDatabase>( ( resolve, reject ) => {
		const request = indexedDB.open( databaseName, databaseVersion );
		request.addEventListener( "upgradeneeded", () => {
			request
				.result
				.createObjectStore( entryStore, { keyPath: "id" } )
				.createIndex( siteIndex, [ "host", "savedAt" ] );
		} );
		request.addEventListener( "success", () => {
			const database = request.result;
			database.addEventListener( "close", () => {
				openingDatabase = null;
			} );
			resolve( database );
		} );
		request.addEventListener( "error", () => {
			openingDatabase = null;
			reject( request.error );
		} );
	} );

const finished = ( transaction: IDBTransaction ) =>
	new Promise<void>( ( resolve, reject ) => {
		transaction.addEventListener( "complete", () => resolve() );
		transaction.addEventListener( "error", () => reject( transaction.error ) );
		transaction.addEventListener( "abort", () => reject( transaction.error ) );
	} );

const entriesFor = async ( mode: IDBTransactionMode ) => {
	const transaction = ( await openDatabase() ).transaction( entryStore, mode );
	return { transaction, entries: transaction.objectStore( entryStore ) };
};

const siteRange = ( host: string ) => IDBKeyRange.bound( [ host, -Infinity ], [ host, Infinity ] );

const newestFirst = ( entries: LibraryEntry[] ) =>
	entries.sort( ( first, second ) => second.savedAt - first.savedAt );

export const addEntry = async (
	newEntry: NewEntry,
	snapshotHtml: string | null
): Promise<LibraryEntry> => {
	const { entry, files } = entryRecordOf( newEntry, snapshotHtml, {
		id: crypto.randomUUID(),
		savedAt: Date.now()
	} );
	const folder = entryFolderOf( entry );
	try {
		await writeFiles( folder, files );
		const { transaction, entries } = await entriesFor( "readwrite" );
		entries.put( entry );
		await finished( transaction );
		return entry;
	} catch ( error ) {
		await removeFolder( folder ).catch( () => undefined );
		throw error;
	}
};

export const listEntries = async () => {
	const { entries } = await entriesFor( "readonly" );
	return newestFirst( await requestResult<LibraryEntry[]>( entries.getAll() ) );
};

export const listSiteEntries = async ( host: string ) => {
	const { entries } = await entriesFor( "readonly" );
	return newestFirst(
		await requestResult<LibraryEntry[]>(
			entries.index( siteIndex ).getAll( siteRange( host ) )
		)
	);
};

export const readEntry = async ( entry: LibraryEntry ): Promise<EntryContent | null> => {
	const folder = entryFolderOf( entry );
	const text = await readText( folder, contentFile );
	return text
		? joinContent( JSON.parse( text ) as StoredContent, dataUrlReaderOf( folder ) )
		: null;
};

export const readEntries = async ( entries: LibraryEntry[] ) =>
	( await Promise.all( entries.map( async ( entry ) => {
		const content = await readEntry( entry );
		return content ? [ { entry, content } ] : [];
	} ) ) )
		.flat();

export const readSnapshot = ( entry: LibraryEntry ) =>
	entry.hasSnapshot ? readText( entryFolderOf( entry ), snapshotFile ) : Promise.resolve( null );

export const readEntryFile = ( entry: LibraryEntry, ref: FileRef ) =>
	readFile( entryFolderOf( entry ), ref.path ).catch( () => null );

export const readEntryJson = async <Value>( entry: LibraryEntry, ref: FileRef ) => {
	const file = await readEntryFile( entry, ref );
	return file ? JSON.parse( await file.text() ) as Value : null;
};

export const assetRefOf = ( { name, type, size }: PageAsset ): FileRef => ( {
	path: assetPath( name ),
	type,
	size
} );

export const readPageDocument = async ( entry: LibraryEntry, page: StoredPage ) => {
	const html = await readSnapshot( entry );
	if ( html === null ) return null;
	const read = dataUrlReaderOf( entryFolderOf( entry ) );
	const used = new Set( assetNamesIn( html ) );
	const inlined = await Promise.all(
		page
			.assets
			.filter( ( { name } ) => used.has( name ) )
			.map( async ( asset ) => [ asset.name, await read( assetRefOf( asset ) ) ] as const )
	);
	return inlineAssets(
		html,
		new Map(
			inlined.flatMap( ( [ name, data ] ) => ( data ? [ [ name, data ] as const ] : [] ) )
		)
	);
};

export const readThumbnail = async ( entry: LibraryEntry ) =>
	entry.thumbnail ? readFile( entryFolderOf( entry ), entry.thumbnail.path ) : null;

export const deleteEntry = async ( entry: LibraryEntry ) => {
	const { transaction, entries } = await entriesFor( "readwrite" );
	entries.delete( entry.id );
	await finished( transaction );
	await removeFolder( entryFolderOf( entry ) );
};

export const deleteSite = async ( host: string ) => {
	const { transaction, entries } = await entriesFor( "readwrite" );
	const ids = await requestResult( entries.index( siteIndex ).getAllKeys( siteRange( host ) ) );
	ids.forEach( ( id ) => entries.delete( id ) );
	await finished( transaction );
	await removeFolder( siteFolderOf( host ) );
};

export const renameEntry = async ( entry: LibraryEntry, name: string ) => {
	const { transaction, entries } = await entriesFor( "readwrite" );
	entries.put( { ...entry, name } );
	await finished( transaction );
};
