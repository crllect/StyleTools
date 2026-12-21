import { readPrematureInjection } from "../shared/prematureInjection";
import type { ListedScript, UserScript, UserScriptOperation, UserScriptsState } from "../shared/userScripts";
import { metadataOf } from "../shared/userScripts";
import { queuedRuns } from "./queue";

const scriptsKey = "userScripts";
const errorsKey = "userScriptErrors";
const syncDelayMs = 400;
const maxScriptLength = 500_000;

type UserScriptMessage = { type: "userScriptValue"; id: string; key: string; value: unknown } | {
	type: "userScriptError";
	id: string;
	message: string;
};

const readScripts = async (): Promise<UserScript[]> => {
	const stored: unknown = ( await chrome.storage.local.get( scriptsKey ) )[scriptsKey];
	return Array.isArray( stored ) ? stored as UserScript[] : [];
};

const writeScripts = ( scripts: UserScript[] ) =>
	chrome.storage.local.set( { [scriptsKey]: scripts } );

const readErrors = async (): Promise<Record<string, string>> => {
	const stored: unknown = ( await chrome.storage.session.get( errorsKey ) )[errorsKey];
	return typeof stored === "object" && stored !== null ? stored as Record<string, string> : {};
};

const setError = async ( id: string, message: string | null ) => {
	const errors = await readErrors();
	if ( message === null ) delete errors[id];
	else errors[id] = message;
	await chrome.storage.session.set( { [errorsKey]: errors } );
};

const isAvailable = () => {
	try {
		return typeof chrome.userScripts?.getScripts === "function";
	} catch {
		return false;
	}
};

const prelude = ( script: UserScript, name: string ) => `
const __styleToolsScript = ${JSON.stringify( script.id )};
const __styleToolsValues = ${JSON.stringify( script.values )};
const GM_addStyle = ( css ) => {
	const style = document.createElement( "style" );
	style.textContent = css;
	( document.head ?? document.documentElement ).append( style );
	return style;
};
const GM_getValue = ( key, fallback ) => ( key in __styleToolsValues ? __styleToolsValues[key] : fallback );
const GM_setValue = ( key, value ) => {
	__styleToolsValues[key] = value;
	chrome.runtime.sendMessage( { type: "userScriptValue", id: __styleToolsScript, key, value } );
};
const GM_log = ( ...parts ) => console.log( ${JSON.stringify( `[${name}]` )}, ...parts );
const StyleTools = { shadowRootOf: ( element ) => element.shadowRoot ?? null };
`;

const wrapped = ( script: UserScript, name: string ) =>
	`${prelude( script, name )}
try {
${script.code}
} catch ( error ) {
	chrome.runtime.sendMessage( { type: "userScriptError", id: __styleToolsScript, message: String( error?.stack ?? error ) } );
}`;

const inSyncOrder = queuedRuns();

const syncUserScriptsNow = async () => {
	if ( !isAvailable() ) return false;
	await chrome.userScripts.configureWorld( { messaging: true } );
	const registered = await chrome.userScripts.getScripts();
	if ( registered.length > 0 ) {
		await chrome.userScripts.unregister( { ids: registered.map( ( { id } ) => id ) } );
	}
	if ( !await readPrematureInjection() ) return true;
	for ( const script of await readScripts() ) {
		if ( !script.enabled ) continue;
		const metadata = metadataOf( script.code );
		if ( metadata.matches.length === 0 ) {
			await setError( script.id, "Add at least one @match line" );
			continue;
		}
		try {
			await chrome.userScripts.register( [ {
				id: script.id,
				matches: metadata.matches,
				...( metadata.excludes.length > 0 ? { excludeMatches: metadata.excludes } : {} ),
				runAt: metadata.runAt,
				world: "USER_SCRIPT",
				js: [ { code: wrapped( script, metadata.name ) } ]
			} ] );
			await setError( script.id, null );
		} catch ( error ) {
			await setError( script.id, String( error ) );
		}
	}
	return true;
};

export const syncUserScripts = () => inSyncOrder( syncUserScriptsNow );

let pendingSync: ReturnType<typeof setTimeout> | undefined;

const syncSoon = () => {
	clearTimeout( pendingSync );
	pendingSync = setTimeout( () => void syncUserScripts(), syncDelayMs );
};

const listScripts = async (): Promise<UserScriptsState> => {
	const errors = await readErrors();
	return {
		available: isAvailable(),
		prematureInjection: await readPrematureInjection(),
		scripts: ( await readScripts() ).map( ( script ): ListedScript => ( {
			...script,
			metadata: metadataOf( script.code ),
			error: errors[script.id] ?? null
		} ) )
	};
};

export const runUserScripts = async ( operation: UserScriptOperation ) => {
	listenToUserScripts();
	if ( operation.kind === "list" ) return listScripts();
	const scripts = await readScripts();
	if ( operation.kind === "save" ) {
		if ( operation.code.length > maxScriptLength ) return null;
		const existing = scripts.find( ( { id } ) => id === operation.id );
		const next = existing
			? scripts.map( ( script ) =>
				script.id === existing.id ? { ...script, code: operation.code } : script
			)
			: [ ...scripts, {
				id: `script-${crypto.randomUUID()}`,
				code: operation.code,
				enabled: true,
				values: {}
			} ];
		await writeScripts( next );
	}
	if ( operation.kind === "toggle" ) {
		await writeScripts(
			scripts.map( ( script ) =>
				script.id === operation.id ? { ...script, enabled: operation.enabled } : script
			)
		);
	}
	if ( operation.kind === "delete" ) {
		await writeScripts( scripts.filter( ( { id } ) => id !== operation.id ) );
		await setError( operation.id, null );
	}
	await syncUserScripts();
	return listScripts();
};

const isUserScriptMessage = ( value: unknown ): value is UserScriptMessage =>
	typeof value === "object"
	&& value !== null
	&& "type" in value
	&& "id" in value
	&& ( value.type === "userScriptValue" || value.type === "userScriptError" );

let isListening = false;

export const listenToUserScripts = () => {
	if ( isListening || !isAvailable() ) return;
	isListening = true;
	chrome.runtime.onUserScriptMessage.addListener( ( message: unknown ) => {
		if ( !isUserScriptMessage( message ) ) return;
		if ( message.type === "userScriptError" ) {
			void setError( message.id, String( message.message ).slice( 0, 2000 ) );
			return;
		}
		void readScripts().then( async ( scripts ) => {
			await writeScripts(
				scripts.map( ( script ) =>
					script.id === message.id
						? {
							...script,
							values: {
								...script.values,
								[String( message.key )]: message.value
							}
						}
						: script
				)
			);
			syncSoon();
		} );
	} );
};
