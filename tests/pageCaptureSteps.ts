import type { Page } from "playwright";

export const viewport = { width: 1200, height: 800 };

export const capturePageFromPanel = async (
	styleTools: <Result>( script: string ) => Promise<Result>,
	toggles: Record<string, boolean> = {}
) => {
	const toggleScript = Object
		.entries( toggles )
		.map(
			( [ label, on ], index ) => `
		const toggle${index} = await waitFor( () => [ ...document.querySelectorAll( "label.check" ) ].find( ( candidate ) => candidate.textContent.trim() === ${
				JSON.stringify( label )
			} ) );
		if ( toggle${index}.querySelector( "input" ).checked !== ${on} ) {
			toggle${index}.querySelector( "input" ).click();
		}`
		)
		.join( "" );
	return styleTools<string>( `
		${toggleScript}
		const button = await waitFor( () => byText( "button", "Capture page" ), 5000 );
		button.click();
		const status = await waitFor( () => {
			const text = button.parentElement.querySelector( '[role="status"]' )?.textContent ?? "";
			return text ? text : null;
		}, 60000 );
		return status;
	` );
};

export const openSavedPage = async ( gallery: Page, extensionOrigin: string, name: RegExp ) => {
	await gallery.goto( `${extensionOrigin}/gallery/gallery.html` );
	const item = gallery.locator( ".libraryItem", {
		has: gallery.locator( ".tag", { hasText: "Page" } ),
		hasText: name
	} );
	await item.first().locator( ".preview" ).click();
	await gallery.waitForSelector( ".snapshotFrame" );
	return await gallery.locator( ".snapshotFrame" ).getAttribute( "srcdoc" ) ?? "";
};

export const openOffline = async ( page: Page, html: string ) => {
	const offline = await page.context().newPage();
	await offline.setViewportSize( viewport );
	const requests: string[] = [];
	offline.on( "request", ( request ) => {
		if ( !request.url().startsWith( "data:" ) ) requests.push( request.url() );
	} );
	await page.context().setOffline( true );
	await offline.goto( `data:text/html;base64,${Buffer.from( html ).toString( "base64" )}` );
	await offline.evaluate( "document.fonts.ready.then( () => 0 )" );
	await offline.waitForTimeout( 300 );
	return { offline, requests };
};
