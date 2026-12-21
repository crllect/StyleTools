import { readShadowRootOpening, shadowRootOpeningKey } from "../shared/frames/shadowProtocol";
import { prematureInjectionKey, readPrematureInjection } from "../shared/prematureInjection";
import { queuedRuns } from "./queue";

const allSites = [ "<all_urls>" ];

const hasHostAccess = () => chrome.permissions.contains( { origins: allSites } );

const webPage = /^https?:/;

export const hasSiteAccess = async ( url: string ) =>
	webPage.test( url ) && URL.canParse( url )
		? chrome.permissions.contains( { origins: [ `${new URL( url ).origin}/*` ] } )
		: hasHostAccess();

const grantedMatches = async () => {
	const origins = ( await chrome.permissions.getAll() ).origins ?? [];
	return origins.includes( allSites[0] ?? "" ) ? allSites : origins;
};

const mainWorldScriptsNow = async () => [
	"mainWorld/timeScale.js",
	"mainWorld/colorScheme.js",
	"mainWorld/profilerHooks.js",
	...( await readShadowRootOpening() ? [ "mainWorld/openShadowRoots.js" ] : [] )
];

export const injectMainWorldHooksInto = async ( tabId: number, frameId: number ) => {
	const files = await mainWorldScriptsNow();
	await chrome
		.scripting
		.executeScript( {
			target: { tabId, frameIds: [ frameId ] },
			files,
			world: "MAIN",
			injectImmediately: true
		} )
		.catch( () => null );
};

const injectMainWorldHooks = async ( tabId: number ) => {
	await injectMainWorldHooksInto( tabId, 0 );
};

export const injectIntoOpenTab = async ( tabId: number ) => {
	void injectMainWorldHooks( tabId );
	const injected = await chrome
		.scripting
		.executeScript( {
			target: { tabId, allFrames: true },
			files: [ "bootstrap.js" ],
			injectImmediately: true
		} )
		.catch( () => null );
	return injected !== null;
};

const injectingTabs = new Set<number>();
const queuedTabs = new Set<number>();

export const injectNewFramesOnce = async ( tabId: number ): Promise<boolean> => {
	if ( injectingTabs.has( tabId ) ) {
		queuedTabs.add( tabId );
		return true;
	}
	injectingTabs.add( tabId );
	try {
		await injectIntoOpenTab( tabId );
	} finally {
		injectingTabs.delete( tabId );
	}
	return queuedTabs.delete( tabId ) ? injectNewFramesOnce( tabId ) : true;
};

const registrationsFor = async (
	matches: string[]
): Promise<chrome.scripting.RegisteredContentScript[]> => {
	const shared = {
		matches,
		allFrames: true,
		matchOriginAsFallback: true,
		runAt: "document_start" as const,
		persistAcrossSessions: true
	};
	const mainWorldScripts = await mainWorldScriptsNow();
	return [
		{ ...shared, id: "bootstrap", js: [ "bootstrap.js" ], world: "ISOLATED" },
		{ ...shared, id: "mainWorldHooks", js: mainWorldScripts, world: "MAIN" }
	];
};

const inRegistrationOrder = queuedRuns();

const syncRegistrationsNow = async () => {
	const registered = await chrome.scripting.getRegisteredContentScripts();
	if ( registered.length > 0 ) {
		await chrome.scripting.unregisterContentScripts( {
			ids: registered.map( ( script ) => script.id )
		} );
	}
	const matches = await readPrematureInjection() ? await grantedMatches() : [];
	if ( matches.length > 0 ) {
		await chrome.scripting.registerContentScripts( await registrationsFor( matches ) );
	}
};

export const syncRegistrations = () => inRegistrationOrder( syncRegistrationsNow );

export const setShadowRootOpening = async ( enabled: boolean ) => {
	await chrome.storage.local.set( { [shadowRootOpeningKey]: enabled } );
	await syncRegistrations();
	return true;
};

export const setPrematureInjection = async ( enabled: boolean ) => {
	await chrome.storage.local.set( { [prematureInjectionKey]: enabled } );
	await syncRegistrations();
	return true;
};
