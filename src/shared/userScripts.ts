import { isRecord } from "./persistenceProtocol";

export type UserScript = {
	id: string;
	code: string;
	enabled: boolean;
	values: Record<string, unknown>;
};

export type ScriptMetadata = {
	name: string;
	matches: string[];
	excludes: string[];
	runAt: "document_start" | "document_end" | "document_idle";
	grants: string[];
};

export type ListedScript = UserScript & { metadata: ScriptMetadata; error: string | null };

export type UserScriptsState = {
	available: boolean;
	prematureInjection: boolean;
	scripts: ListedScript[];
};

export type UserScriptOperation =
	| { kind: "list" }
	| { kind: "save"; id: string | null; code: string }
	| { kind: "toggle"; id: string; enabled: boolean }
	| { kind: "delete"; id: string };

const runAtOf = ( value: string ): ScriptMetadata["runAt"] => {
	if ( value === "document-start" ) return "document_start";
	if ( value === "document-end" ) return "document_end";
	return "document_idle";
};

export const metadataOf = ( code: string ): ScriptMetadata => {
	const header = /\/\/\s*==UserScript==([\s\S]*?)\/\/\s*==\/UserScript==/.exec( code )?.[1] ?? "";
	const values = ( key: string ) =>
		[ ...header.matchAll( new RegExp( `//\\s*@${key}\\s+(.+)`, "g" ) ) ].map( ( match ) =>
			( match[1] ?? "" ).trim()
		);
	return {
		name: values( "name" )[0] ?? "Untitled script",
		matches: values( "match" ),
		excludes: values( "exclude" ),
		runAt: runAtOf( values( "run-at" )[0] ?? "" ),
		grants: values( "grant" )
	};
};

const everySite = /^(<all_urls>|(\*|https?):\/\/\*\/)/;

export const isEverySite = ( metadata: ScriptMetadata ) =>
	metadata.matches.some( ( pattern ) => everySite.test( pattern ) );

const hostOf = ( pattern: string ) => /^[^:]+:\/\/([^/]+)/.exec( pattern )?.[1] ?? null;

export const runsOnSite = ( metadata: ScriptMetadata, site: string ) =>
	metadata.matches.some( ( pattern ) => {
		const host = hostOf( pattern );
		if ( !host || host === "*" ) return false;
		const bare = host.replace( /^\*\./, "" );
		return site === bare || site.endsWith( `.${bare}` );
	} );

export const newScriptTemplate = ( site: string | null ) =>
	`// ==UserScript==
// @name        New script
// @match       *://${site ? `${site}/*` : "*/*"}
// @run-at      document-idle
// @grant       GM_addStyle
// ==/UserScript==

GM_addStyle( \`
	body { outline: 4px solid hotpink; }
\` );
`;

export const isUserScriptOperation = ( value: unknown ): value is UserScriptOperation => {
	if ( !isRecord( value ) ) return false;
	if ( value.kind === "list" ) return true;
	if ( value.kind === "save" ) {
		return ( value.id === null || typeof value.id === "string" )
			&& typeof value.code === "string";
	}
	if ( value.kind === "toggle" ) {
		return typeof value.id === "string" && typeof value.enabled === "boolean";
	}
	return value.kind === "delete" && typeof value.id === "string";
};
