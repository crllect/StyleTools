import { isRecord } from "./persistenceProtocol";

export type StorageArea = "local" | "session";

export type KeyValue = { key: string; value: string };

export type StoredRecord = { keyJson: string; keyText: string; value: string; isEditable: boolean };

export type ObjectStoreInfo = {
	name: string;
	keyPath: string | null;
	count: number;
	indexes: string[];
	records: StoredRecord[];
};

export type DatabaseInfo = { name: string; version: number; stores: ObjectStoreInfo[] };

export type CacheInfo = { name: string; entries: string[] };

export type FileInfo = { path: string; kind: "file" | "directory"; size: number };

export type WorkerInfo = { scope: string; scriptUrl: string; state: string; isWaiting: boolean };

export type BucketInfo = {
	name: string;
	persisted: boolean;
	usage: number;
	quota: number;
	durability: string;
};

export type SiteData = {
	origin: string;
	usage: { usage: number; quota: number; details: Record<string, number> };
	local: KeyValue[];
	session: KeyValue[];
	databases: DatabaseInfo[];
	caches: CacheInfo[];
	files: FileInfo[];
	workers: WorkerInfo[];
	buckets: BucketInfo[];
};

export type SiteDataOperation =
	| { kind: "list" }
	| { kind: "setItem"; area: StorageArea; key: string; value: string }
	| { kind: "removeItem"; area: StorageArea; key: string }
	| { kind: "clearArea"; area: StorageArea }
	| { kind: "putRecord"; database: string; store: string; keyJson: string; value: string }
	| { kind: "deleteRecord"; database: string; store: string; keyJson: string }
	| { kind: "clearStore"; database: string; store: string }
	| { kind: "deleteDatabase"; database: string }
	| { kind: "deleteCache"; name: string }
	| { kind: "deleteCacheEntry"; name: string; url: string }
	| { kind: "deleteFile"; path: string }
	| { kind: "readFile"; path: string }
	| { kind: "writeFile"; path: string; base64: string }
	| { kind: "makeDirectory"; path: string }
	| { kind: "renameEntry"; path: string; name: string }
	| { kind: "unregisterWorker"; scope: string }
	| { kind: "updateWorker"; scope: string }
	| { kind: "skipWaiting"; scope: string }
	| { kind: "deleteBucket"; name: string }
	| { kind: "clearEverything" };

const operationFields: Record<SiteDataOperation["kind"], string[]> = {
	list: [],
	setItem: [ "area", "key", "value" ],
	removeItem: [ "area", "key" ],
	clearArea: [ "area" ],
	putRecord: [ "database", "store", "keyJson", "value" ],
	deleteRecord: [ "database", "store", "keyJson" ],
	clearStore: [ "database", "store" ],
	deleteDatabase: [ "database" ],
	deleteCache: [ "name" ],
	deleteCacheEntry: [ "name", "url" ],
	deleteFile: [ "path" ],
	readFile: [ "path" ],
	writeFile: [ "path", "base64" ],
	makeDirectory: [ "path" ],
	renameEntry: [ "path", "name" ],
	unregisterWorker: [ "scope" ],
	updateWorker: [ "scope" ],
	skipWaiting: [ "scope" ],
	deleteBucket: [ "name" ],
	clearEverything: []
};

export const isSiteDataOperation = ( value: unknown ): value is SiteDataOperation => {
	if ( !isRecord( value ) || typeof value.kind !== "string" ) return false;
	const fields = Object.hasOwn( operationFields, value.kind )
		? operationFields[value.kind as SiteDataOperation["kind"]]
		: null;
	if ( !fields ) return false;
	if ( "area" in value && value.area !== "local" && value.area !== "session" ) return false;
	return fields.every( ( field ) => typeof value[field] === "string" );
};

export type CookieInfo = {
	name: string;
	value: string;
	domain: string;
	path: string;
	secure: boolean;
	httpOnly: boolean;
	sameSite: string;
	expires: number | null;
};

export type CookieOperation = { kind: "list" } | {
	kind: "set";
	name: string;
	value: string;
	path: string;
} | { kind: "remove"; name: string };

export const isCookieOperation = ( value: unknown ): value is CookieOperation => {
	if ( !isRecord( value ) ) return false;
	if ( value.kind === "list" ) return true;
	if ( value.kind === "remove" ) return typeof value.name === "string";
	return value.kind === "set"
		&& typeof value.name === "string"
		&& typeof value.value === "string"
		&& typeof value.path === "string";
};
