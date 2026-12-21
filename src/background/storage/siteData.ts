import type { CookieInfo, CookieOperation, SiteData, SiteDataOperation } from "../../shared/siteData";

const siteDataWorker = async ( operationJson: string ): Promise<unknown> => {
	const operation = JSON.parse( operationJson ) as SiteDataOperation;
	const maxItems = 500;
	const maxRecords = 50;
	const maxValueLength = 4000;
	const maxFiles = 300;

	const clip = ( text: string ) =>
		text.length > maxValueLength ? `${text.slice( 0, maxValueLength )}` : text;

	const done = <Result>( request: IDBRequest<Result> ) =>
		new Promise<Result>( ( resolve, reject ) => {
			request.onsuccess = () => resolve( request.result );
			request.onerror = () => reject( request.error );
		} );

	const openDatabase = ( name: string ) =>
		new Promise<IDBDatabase>( ( resolve, reject ) => {
			const request = indexedDB.open( name );
			request.onsuccess = () => resolve( request.result );
			request.onerror = () => reject( request.error );
			request.onblocked = () => reject( new Error( "Blocked" ) );
		} );

	const describeValue = ( value: unknown ) => {
		if ( value instanceof Blob ) {
			return { text: `[${value.type || "Blob"} ${value.size} bytes]`, json: false };
		}
		if ( value instanceof ArrayBuffer ) {
			return { text: `[ArrayBuffer ${value.byteLength} bytes]`, json: false };
		}
		try {
			const text = JSON.stringify( value );
			const isPlain = text !== undefined
				&& JSON.stringify( JSON.parse( text ) ) === text
				&& !( value instanceof Date )
				&& !( value instanceof Map )
				&& !( value instanceof Set );
			return { text: text ?? String( value ), json: isPlain };
		} catch {
			return { text: String( value ), json: false };
		}
	};

	const storeOf = ( area: string ) => ( area === "session" ? sessionStorage : localStorage );

	const entriesOf = ( storage: Storage ) =>
		Array.from( { length: Math.min( storage.length, maxItems ) }, ( _, index ) => {
			const key = storage.key( index ) ?? "";
			return { key, value: clip( storage.getItem( key ) ?? "" ) };
		} );

	const listDatabases = async () => {
		const infos = await indexedDB.databases();
		return Promise.all( infos.map( async ( { name = "", version = 0 } ) => {
			const database = await openDatabase( name );
			try {
				const stores = await Promise.all(
					[ ...database.objectStoreNames ].map( async ( storeName ) => {
						const store = database.transaction( storeName, "readonly" ).objectStore(
							storeName
						);
						const [ count, keys, values ] = await Promise.all( [
							done( store.count() ),
							done( store.getAllKeys( null, maxRecords ) ),
							done( store.getAll( null, maxRecords ) )
						] );
						return {
							name: storeName,
							keyPath: Array.isArray( store.keyPath )
								? store.keyPath.join( "," )
								: store.keyPath,
							count,
							indexes: [ ...store.indexNames ],
							records: keys.map( ( key, index ) => {
								const described = describeValue( values[index] );
								return {
									keyJson: JSON.stringify( key ),
									keyText: typeof key === "string" ? key : JSON.stringify( key ),
									value: clip( described.text ),
									isEditable: described.json
								};
							} )
						};
					} )
				);
				return { name, version, stores };
			} finally {
				database.close();
			}
		} ) );
	};

	const listCaches = async () =>
		Promise.all( ( await caches.keys() ).map( async ( name ) => {
			const cache = await caches.open( name );
			const requests = await cache.keys();
			return {
				name,
				entries: requests.slice( 0, maxItems ).map( ( request ) => request.url )
			};
		} ) );

	const listFiles = async () => {
		const files: { path: string; kind: "file" | "directory"; size: number }[] = [];
		const walk = async ( directory: FileSystemDirectoryHandle, prefix: string ) => {
			for await (
				const [ name, handle ] of directory as unknown as AsyncIterable<
					[ string, FileSystemHandle ]
				>
			) {
				if ( files.length >= maxFiles ) return;
				const path = `${prefix}${name}`;
				if ( handle.kind === "file" ) {
					files.push( {
						path,
						kind: "file",
						size: ( await ( handle as FileSystemFileHandle ).getFile() ).size
					} );
				} else {
					files.push( { path, kind: "directory", size: 0 } );
					await walk( handle as FileSystemDirectoryHandle, `${path}/` );
				}
			}
		};
		await walk( await navigator.storage.getDirectory(), "" );
		return files;
	};

	const handleAt = async ( path: string ) => {
		const parts = path.split( "/" ).filter( Boolean );
		const name = parts.pop() ?? "";
		let directory = await navigator.storage.getDirectory();
		for ( const part of parts ) directory = await directory.getDirectoryHandle( part );
		return { directory, name };
	};

	const listWorkers = async () =>
		( await navigator.serviceWorker.getRegistrations() ).map( ( registration ) => {
			const worker = registration.active ?? registration.waiting ?? registration.installing;
			return {
				scope: registration.scope,
				scriptUrl: worker?.scriptURL ?? "",
				state: worker?.state ?? "none",
				isWaiting: registration.waiting !== null
			};
		} );

	type Bucket = {
		persisted: () => Promise<boolean>;
		estimate: () => Promise<StorageEstimate>;
		durability: () => Promise<string>;
	};
	type Buckets = {
		keys: () => Promise<string[]>;
		open: ( name: string ) => Promise<Bucket>;
		delete: ( name: string ) => Promise<void>;
	};
	const buckets = ( navigator as unknown as { storageBuckets?: Buckets } ).storageBuckets;

	const listBuckets = async () => {
		if ( !buckets ) return [];
		return Promise.all( ( await buckets.keys() ).map( async ( name ) => {
			const bucket = await buckets.open( name );
			const estimate = await bucket.estimate();
			return {
				name,
				persisted: await bucket.persisted(),
				usage: estimate.usage ?? 0,
				quota: estimate.quota ?? 0,
				durability: await bucket.durability?.() ?? "default"
			};
		} ) );
	};

	const registrationAt = async ( scope: string ) =>
		( await navigator.serviceWorker.getRegistrations() ).find( ( registration ) =>
			registration.scope === scope
		) ?? null;

	const safely = async <Result>( read: () => Promise<Result>, fallback: Result ) => {
		try {
			return await read();
		} catch {
			return fallback;
		}
	};

	const clearEverything = async () => {
		const clearOpfs = async () => {
			const root = await navigator.storage.getDirectory();
			for await (
				const [ name ] of root as unknown as AsyncIterable<[ string, FileSystemHandle ]>
			) {
				await root.removeEntry( name, { recursive: true } );
			}
		};
		const steps = [
			async () => localStorage.clear(),
			async () => sessionStorage.clear(),
			async () =>
				Promise.allSettled(
					( await indexedDB.databases() ).map( ( { name } ) =>
						name ? done( indexedDB.deleteDatabase( name ) ) : null
					)
				),
			async () =>
				Promise.allSettled(
					( await caches.keys() ).map( ( name ) => caches.delete( name ) )
				),
			clearOpfs,
			async () =>
				Promise.allSettled(
					( await navigator.serviceWorker.getRegistrations() ).map( ( registration ) =>
						registration.unregister()
					)
				),
			async () =>
				buckets
					? Promise.allSettled(
						( await buckets.keys() ).map( ( name ) => buckets.delete( name ) )
					)
					: null
		];
		const results = await Promise.allSettled( steps.map( ( step ) => step() ) );
		return results.every( ( result ) => result.status === "fulfilled" );
	};

	switch ( operation.kind ) {
		case "list": {
			const estimate = await safely(
				() => navigator.storage.estimate(),
				{} as StorageEstimate
			);
			const result: SiteData = {
				origin: location.origin,
				usage: {
					usage: estimate.usage ?? 0,
					quota: estimate.quota ?? 0,
					details: ( estimate as { usageDetails?: Record<string, number> } ).usageDetails
						?? {}
				},
				local: entriesOf( localStorage ),
				session: entriesOf( sessionStorage ),
				databases: await safely( listDatabases, [] ),
				caches: await safely( listCaches, [] ),
				files: await safely( listFiles, [] ),
				workers: await safely( listWorkers, [] ),
				buckets: await safely( listBuckets, [] )
			};
			return result;
		}
		case "setItem":
			storeOf( operation.area ).setItem( operation.key, operation.value );
			return true;
		case "removeItem":
			storeOf( operation.area ).removeItem( operation.key );
			return true;
		case "clearArea":
			storeOf( operation.area ).clear();
			return true;
		case "putRecord": {
			const database = await openDatabase( operation.database );
			try {
				const store = database.transaction( operation.store, "readwrite" ).objectStore(
					operation.store
				);
				const value: unknown = JSON.parse( operation.value );
				await done(
					store.keyPath === null
						? store.put( value, JSON.parse( operation.keyJson ) as IDBValidKey )
						: store.put( value )
				);
				return true;
			} finally {
				database.close();
			}
		}
		case "deleteRecord":
		case "clearStore": {
			const database = await openDatabase( operation.database );
			try {
				const store = database.transaction( operation.store, "readwrite" ).objectStore(
					operation.store
				);
				await done(
					operation.kind === "clearStore"
						? store.clear()
						: store.delete( JSON.parse( operation.keyJson ) as IDBValidKey )
				);
				return true;
			} finally {
				database.close();
			}
		}
		case "deleteDatabase":
			await done( indexedDB.deleteDatabase( operation.database ) );
			return true;
		case "deleteCache":
			return caches.delete( operation.name );
		case "deleteCacheEntry":
			return ( await caches.open( operation.name ) ).delete( operation.url );
		case "deleteFile": {
			const { directory, name } = await handleAt( operation.path );
			await directory.removeEntry( name, { recursive: true } );
			return true;
		}
		case "readFile": {
			const { directory, name } = await handleAt( operation.path );
			const file = await ( await directory.getFileHandle( name ) ).getFile();
			const bytes = new Uint8Array( await file.arrayBuffer() );
			let binary = "";
			for ( const byte of bytes ) binary += String.fromCharCode( byte );
			return btoa( binary );
		}
		case "writeFile": {
			const { directory, name } = await handleAt( operation.path );
			const writable = await ( await directory.getFileHandle( name, { create: true } ) )
				.createWritable();
			await writable.write(
				Uint8Array.from(
					atob( operation.base64 ),
					( character ) => character.charCodeAt( 0 )
				)
			);
			await writable.close();
			return true;
		}
		case "makeDirectory": {
			const { directory, name } = await handleAt( operation.path );
			await directory.getDirectoryHandle( name, { create: true } );
			return true;
		}
		case "renameEntry": {
			const { directory, name } = await handleAt( operation.path );
			const handle = await directory.getFileHandle( name ).catch( () =>
				directory.getDirectoryHandle( name )
			);
			const movable = handle as unknown as { move: ( name: string ) => Promise<void> };
			await movable.move( operation.name );
			return true;
		}
		case "unregisterWorker":
			return ( await registrationAt( operation.scope ) )?.unregister() ?? false;
		case "updateWorker":
			await ( await registrationAt( operation.scope ) )?.update();
			return true;
		case "skipWaiting":
			( await registrationAt( operation.scope ) )?.waiting?.postMessage( {
				type: "SKIP_WAITING"
			} );
			return true;
		case "deleteBucket":
			await buckets?.delete( operation.name );
			return true;
		case "clearEverything":
			return clearEverything();
	}
	return null;
};

export const runSiteData = async ( tabId: number, operation: SiteDataOperation ) => {
	const [ result ] = await chrome.scripting.executeScript( {
		target: { tabId, frameIds: [ 0 ] },
		func: siteDataWorker,
		args: [ JSON.stringify( operation ) ]
	} );
	return result?.result ?? null;
};

const originOfTab = async ( tabId: number ) => {
	const { url } = await chrome.tabs.get( tabId );
	return url && URL.canParse( url ) ? new URL( url ) : null;
};

const cookieInfoOf = ( cookie: chrome.cookies.Cookie ): CookieInfo => ( {
	name: cookie.name,
	value: cookie.value,
	domain: cookie.domain,
	path: cookie.path,
	secure: cookie.secure,
	httpOnly: cookie.httpOnly,
	sameSite: cookie.sameSite,
	expires: cookie.expirationDate ?? null
} );

export const runCookies = async ( tabId: number, operation: CookieOperation ) => {
	const url = await originOfTab( tabId );
	if ( !url || !chrome.cookies ) return null;
	if ( operation.kind === "list" ) {
		return ( await chrome.cookies.getAll( { url: url.href } ) ).map( cookieInfoOf );
	}
	if ( operation.kind === "remove" ) {
		return Boolean( await chrome.cookies.remove( { url: url.href, name: operation.name } ) );
	}
	return Boolean(
		await chrome.cookies.set( {
			url: `${url.origin}${operation.path || "/"}`,
			name: operation.name,
			value: operation.value,
			path: operation.path || "/"
		} )
	);
};

const reloadTimeoutMs = 10_000;

const reloadAndWait = ( tabId: number ) =>
	new Promise<void>( ( resolve ) => {
		const finish = () => {
			clearTimeout( timer );
			chrome.tabs.onUpdated.removeListener( listen );
			resolve();
		};
		const listen = ( updatedId: number, change: { status?: string } ) => {
			if ( updatedId === tabId && change.status === "complete" ) finish();
		};
		const timer = setTimeout( finish, reloadTimeoutMs );
		chrome.tabs.onUpdated.addListener( listen );
		void chrome.tabs.reload( tabId ).catch( finish );
	} );

export const resetSite = async ( tabId: number ) => {
	const url = await originOfTab( tabId );
	if ( !url ) return false;
	await runSiteData( tabId, { kind: "clearEverything" } ).catch( () => null );
	if ( chrome.browsingData ) {
		await chrome
			.browsingData
			.remove( { origins: [ url.origin ] }, {
				cache: true,
				cacheStorage: true,
				cookies: true,
				fileSystems: true,
				indexedDB: true,
				localStorage: true,
				serviceWorkers: true
			} )
			.catch( () => null );
	}
	await reloadAndWait( tabId );
	return true;
};
