import { sendRequest } from "../shared/protocol";

export const allSites = "<all_urls>";

export const webPage = /^https?:/;

export const fileUrl = /^file:/;

export const originPattern = ( url: string ) => `${new URL( url ).origin}/*`;

export const hostnameOf = ( url: string ) => URL.canParse( url ) ? new URL( url ).hostname : "";

export const grantOrigins = ( origins: string[], reload: boolean ) => {
	void sendRequest( { type: "expectGrant", reload } );
	return chrome.permissions.request( { origins } ).catch( () => false );
};

export const grantSite = ( url: string, reload: boolean ) =>
	grantOrigins( [ originPattern( url ) ], reload );

export const grantAllSites = ( reload: boolean ) => grantOrigins( [ allSites ], reload );

export const revokeSite = ( url: string ) =>
	chrome.permissions.remove( { origins: [ originPattern( url ) ] } ).catch( () => false );

export const hasAllSites = () =>
	chrome.permissions.contains( { origins: [ allSites ] } ).catch( () => false );

export const hasSite = ( url: string ) =>
	webPage.test( url ) && URL.canParse( url )
		? chrome.permissions.contains( { origins: [ originPattern( url ) ] } ).catch( () => false )
		: hasAllSites();

export const blocksFiles = async () => !await chrome.extension.isAllowedFileSchemeAccess();

export const openExtensionSettings = () =>
	void chrome.tabs.create( { url: `chrome://extensions/?id=${chrome.runtime.id}` } );

export const watchPermissions = ( onChange: () => void ) => {
	chrome.permissions.onAdded.addListener( onChange );
	chrome.permissions.onRemoved.addListener( onChange );
	return () => {
		chrome.permissions.onAdded.removeListener( onChange );
		chrome.permissions.onRemoved.removeListener( onChange );
	};
};
