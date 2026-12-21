import type { ProfileMeta } from "../shared/profile";

export const profileMaxAgeMs = 3 * 24 * 60 * 60 * 1000;

const folderOf = ( kind: ProfileMeta["kind"] ) => ( kind === "profile" ? "profiles" : "rips" );

const sitesDirectory = async () =>
	( await navigator.storage.getDirectory() ).getDirectoryHandle( "sites", { create: true } );

const entriesOf = async ( directory: FileSystemDirectoryHandle ) => {
	const entries: [ string, FileSystemHandle ][] = [];
	for await (
		const entry of directory as unknown as AsyncIterable<[ string, FileSystemHandle ]>
	) {
		entries.push( entry );
	}
	return entries;
};

const directoriesIn = async ( directory: FileSystemDirectoryHandle ) =>
	( await entriesOf( directory ) ).flatMap( ( [ name, handle ] ) =>
		handle.kind === "directory" ? [ { name, handle: handle as FileSystemDirectoryHandle } ] : []
	);

const childDirectory = async ( parent: FileSystemDirectoryHandle, name: string ) => {
	try {
		return await parent.getDirectoryHandle( name );
	} catch {
		return null;
	}
};

const readText = async ( directory: FileSystemDirectoryHandle, name: string ) => {
	try {
		return await ( await ( await directory.getFileHandle( name ) ).getFile() ).text();
	} catch {
		return null;
	}
};

export const runIdOf = ( createdAt: number ) =>
	new Date( createdAt ).toISOString().replaceAll( ":", "-" ).replace( /\.\d+Z$/, "" );

export const saveRun = async ( site: string, meta: ProfileMeta, files: Record<string, string> ) => {
	const siteDirectory = await ( await sitesDirectory() ).getDirectoryHandle( site, {
		create: true
	} );
	const kindDirectory = await siteDirectory.getDirectoryHandle( folderOf( meta.kind ), {
		create: true
	} );
	const runDirectory = await kindDirectory.getDirectoryHandle( meta.id, { create: true } );
	for (
		const [ name, text ] of Object.entries( {
			...files,
			"meta.json": JSON.stringify( meta )
		} )
	) {
		const writable = await ( await runDirectory.getFileHandle( name, { create: true } ) )
			.createWritable();
		await writable.write( text );
		await writable.close();
	}
};

export const listSites = async () =>
	( await directoriesIn( await sitesDirectory() ) ).map( ( { name } ) => name ).sort();

export const listRuns = async ( site: string ): Promise<ProfileMeta[]> => {
	const siteDirectory = await childDirectory( await sitesDirectory(), site );
	if ( !siteDirectory ) return [];
	const runs: ProfileMeta[] = [];
	for ( const kind of [ "profile", "rip" ] as const ) {
		const kindDirectory = await childDirectory( siteDirectory, folderOf( kind ) );
		if ( !kindDirectory ) continue;
		for ( const { handle } of await directoriesIn( kindDirectory ) ) {
			const text = await readText( handle, "meta.json" );
			if ( text ) runs.push( JSON.parse( text ) as ProfileMeta );
		}
	}
	return runs.sort( ( first, second ) => second.createdAt - first.createdAt );
};

export const readRunFile = async (
	site: string,
	kind: ProfileMeta["kind"],
	id: string,
	name: string
) => {
	const siteDirectory = await childDirectory( await sitesDirectory(), site );
	const kindDirectory = siteDirectory
		? await childDirectory( siteDirectory, folderOf( kind ) )
		: null;
	const runDirectory = kindDirectory ? await childDirectory( kindDirectory, id ) : null;
	return runDirectory ? readText( runDirectory, name ) : null;
};

export const deleteRun = async ( site: string, kind: ProfileMeta["kind"], id: string ) => {
	const siteDirectory = await childDirectory( await sitesDirectory(), site );
	const kindDirectory = siteDirectory
		? await childDirectory( siteDirectory, folderOf( kind ) )
		: null;
	await kindDirectory?.removeEntry( id, { recursive: true } );
};

export const sweepExpired = async ( now = Date.now(), maxAgeMs = profileMaxAgeMs ) => {
	let removed = 0;
	for ( const { handle: siteDirectory } of await directoriesIn( await sitesDirectory() ) ) {
		const profiles = await childDirectory( siteDirectory, "profiles" );
		if ( !profiles ) continue;
		for ( const { name, handle } of await directoriesIn( profiles ) ) {
			const text = await readText( handle, "meta.json" );
			const createdAt = text ? ( JSON.parse( text ) as ProfileMeta ).createdAt : 0;
			if ( now - createdAt > maxAgeMs ) {
				await profiles.removeEntry( name, { recursive: true } );
				removed++;
			}
		}
	}
	return removed;
};
