const pendingKey = "reloadAfterGrant";
const pendingMs = 120_000;
const allSites = "<all_urls>";
const scriptableUrl = /^(https?|file):/;

export const expectGrant = async ( reload: boolean ) => {
	if ( reload ) await chrome.storage.session.set( { [pendingKey]: Date.now() } );
	else await chrome.storage.session.remove( pendingKey );
	return true;
};

const covers = ( origins: string[], url: string ) =>
	origins.includes( allSites )
		? scriptableUrl.test( url )
		: URL.canParse( url ) && origins.includes( `${new URL( url ).origin}/*` );

export const reloadGrantedTabs = async ( origins: string[] ) => {
	const requestedAt: unknown = ( await chrome.storage.session.get( pendingKey ) )[pendingKey];
	await chrome.storage.session.remove( pendingKey );
	if ( typeof requestedAt !== "number" || Date.now() - requestedAt > pendingMs ) return;
	const tabs = await chrome.tabs.query( {} );
	for ( const { id, url, audible, discarded } of tabs ) {
		if ( id === undefined || !url || audible || discarded || !covers( origins, url ) ) continue;
		void chrome.tabs.reload( id ).catch( () => undefined );
	}
};
