import assert from "node:assert/strict";
import { runTest } from "./harness.ts";

type IndexRead = {
	count: number;
	bytes: number;
	largest: number;
	keys: string[];
	keyPath: string[];
};

const savesPerSite = 15;
const maxIndexRecordBytes = 600;

const opfsPathsScript = `( async () => {
	const walk = async ( folder, prefix ) => {
		const children = [];
		try {
			for await ( const child of folder ) children.push( child );
		} catch {}
		const found = [];
		for ( const [ name, handle ] of children ) {
			if ( name.endsWith( ".crswap" ) ) continue;
			if ( handle.kind === "file" ) found.push( prefix + name );
			else found.push( ...await walk( handle, prefix + name + "/" ) );
		}
		return found;
	};
	return walk( await navigator.storage.getDirectory(), "" );
} )()`;

const indexReadScript = `( async () => {
	const database = await new Promise( ( resolve, reject ) => {
		const request = indexedDB.open( "styletools-library-index" );
		request.onsuccess = () => resolve( request.result );
		request.onerror = () => reject( request.error );
	} );
	const entries = database.transaction( "entries" ).objectStore( "entries" );
	const records = await new Promise( ( resolve ) => {
		const request = entries.getAll();
		request.onsuccess = () => resolve( request.result );
	} );
	const sizes = records.map( ( record ) => JSON.stringify( record ).length );
	database.close();
	return {
		count: records.length,
		bytes: sizes.reduce( ( total, size ) => total + size, 0 ),
		largest: Math.max( 0, ...sizes ),
		keys: Object.keys( records[0] ?? {} ).sort(),
		keyPath: entries.index( "site" ).keyPath
	};
} )()`;

await runTest(
	"libraryStorage",
	async ( { page, worker, extensionOrigin, settle, openStyleTools } ) => {
		const styleTools = await openStyleTools();
		const opfsPaths = () => worker.evaluate<string[]>( opfsPathsScript );
		const entryFolders = async ( site: string ) =>
			new Set(
				( await opfsPaths() )
					.filter( ( path ) => path.startsWith( `library/${site}/` ) )
					.map( ( path ) => path.split( "/" )[2] )
			);
		const entryCount = async () =>
			new Set(
				( await opfsPaths() )
					.filter( ( path ) => path.startsWith( "library/" ) )
					.map( ( path ) => path.split( "/" ).slice( 1, 3 ).join( "/" ) )
			)
				.size;
		const isCapturing = () =>
			styleTools<boolean>(
				`return document.querySelector( "[aria-label='Tools'] button[aria-label='Capture']" )?.getAttribute( "aria-pressed" ) === "true";`
			);
		const capture = async ( selector: string, name: string ) => {
			if ( !await isCapturing() ) await page.keyboard.press( "c" );
			await settle();
			const box = await page.locator( selector ).boundingBox();
			if ( !box ) throw new Error( `No ${selector}` );
			await page.mouse.move( box.x + box.width / 2, box.y + box.height / 2, { steps: 3 } );
			await page.waitForTimeout( 400 );
			await page.mouse.click( box.x + box.width / 2, box.y + box.height / 2 );
			await styleTools( `
				await waitFor( () => document.querySelector( ".components" )?.dataset.name === ${
				JSON.stringify( name )
			}, 10000 );
				await waitFor( () => {
					const save = byText( "button", "Save to Library" );
					return save && !save.disabled ? save : null;
				}, 20000 );
			` );
			await page.mouse.move( 1100, 700 );
		};
		const saveTimes = async ( times: number ) => {
			for ( let index = 0; index < times; index++ ) {
				const before = await entryCount();
				await styleTools( `byText( "button", "Save to Library" ).click();` );
				for ( let attempt = 0; await entryCount() === before; attempt++ ) {
					assert.ok( attempt < 100, "a save lands in OPFS" );
					await page.waitForTimeout( 50 );
				}
			}
		};

		await styleTools.view( "Components" );
		await capture( "#badge", "Badge" );
		const tabId = await worker.evaluate<number>(
			`chrome.tabs.query( {} ).then( ( tabs ) => tabs.find( ( tab ) => /capture-fidelity/.test( tab.url ?? "" ) )?.id ?? -1 )`
		);
		const sessionCopy = await worker.evaluate<string>(
			`chrome.storage.session.get( "component:${tabId}" ).then( ( stored ) => JSON.stringify( stored[ "component:${tabId}" ] ?? null ) )`
		);
		assert.doesNotMatch( sessionCopy, /data:/, "the session copy carries no data URLs" );
		assert.deepEqual(
			( await opfsPaths() )
				.filter( ( path ) => path.startsWith( `pending/${tabId}/` ) )
				.sort(),
			[
				`pending/${tabId}/assets/fixture-sans-400-normal.woff2`,
				`pending/${tabId}/assets/tile.png`,
				`pending/${tabId}/backdrop.png`,
				`pending/${tabId}/image.png`
			],
			"the capture's binaries wait in the tab's pending folder"
		);
		assert.ok(
			await styleTools<boolean>( `
				await waitFor( () => document.querySelector( ".components iframe" ), 5000 );
				return [ ...document.querySelectorAll( ".components iframe" ) ].some( ( frame ) =>
					/data:font\\/woff2;base64,/.test( frame.srcdoc ) && /data:image\\/png;base64,/.test( frame.srcdoc )
				);
			` ),
			"the panel previews the capture with its assets read from the pending files"
		);

		const firstSite = new URL( page.url() ).hostname;
		await saveTimes( savesPerSite );
		await page.goto( page.url().replace( firstSite, "127.0.0.1" ) );
		await page.waitForTimeout( 1000 );
		await capture( "#chip", "Chip" );
		await saveTimes( savesPerSite );
		const secondSite = "127.0.0.1";
		assert.equal( ( await entryFolders( firstSite ) ).size, savesPerSite );
		assert.equal( ( await entryFolders( secondSite ) ).size, savesPerSite );
		const badgeFiles = ( await opfsPaths() )
			.filter( ( path ) => path.startsWith( `library/${firstSite}/` ) )
			.map( ( path ) => path.split( "/" ).slice( 3 ).join( "/" ) );
		for ( const file of [ "entry.json", "image.png", "backdrop.png", "assets/tile.png" ] ) {
			assert.equal(
				badgeFiles.filter( ( path ) => path === file ).length,
				savesPerSite,
				`every entry folder holds ${file}`
			);
		}

		const gallery = await page.context().newPage();
		await gallery.goto( `${extensionOrigin}/gallery/gallery.html` );
		await gallery.waitForSelector( ".libraryItem" );
		const index = await gallery.evaluate<IndexRead>( indexReadScript );
		assert.equal( index.count, savesPerSite * 2 );
		assert.ok(
			index.largest < maxIndexRecordBytes,
			`index records hold only metadata (${index.largest} bytes)`
		);
		assert.deepEqual( index.keyPath, [ "host", "savedAt" ] );
		assert.deepEqual( index.keys, [
			"bytes",
			"category",
			"hasCss",
			"hasHtml",
			"hasSnapshot",
			"host",
			"id",
			"kind",
			"name",
			"savedAt",
			"size",
			"sourceTitle",
			"sourceUrl",
			"thumbnail"
		] );

		await gallery
			.locator( ".libraryItem", { hasText: "Badge" } )
			.first()
			.locator( ".preview" )
			.click();
		await gallery.waitForSelector( ".liveFrame" );
		const live = await gallery.evaluate<{ font: boolean; tile: string }>( `( () => {
			const doc = document.querySelector( ".liveFrame" ).contentDocument;
			const css = [ ...doc.querySelectorAll( "style" ) ].map( ( style ) => style.textContent ).join( "" );
			const badge = [ ...doc.body.querySelectorAll( "*" ) ].find( ( element ) => element.textContent.trim() === "Badge" );
			return { font: /data:font\\/woff2;base64,/.test( css ), tile: getComputedStyle( badge ).backgroundImage };
		} )()` );
		assert.ok( live.font, "the opened entry embeds the font read from its folder" );
		assert.match(
			live.tile,
			/^url\("data:image\/png;base64,/,
			"the background image is drawn"
		);

		const openedId = ( await gallery.evaluate<string>( "location.hash" ) ).replace(
			"#entry/",
			""
		);
		await gallery.getByRole( "button", { name: "Delete", exact: true } ).first().click();
		await gallery.getByRole( "button", { name: "Yes, delete" } ).first().click();
		for ( let attempt = 0; ( await entryFolders( firstSite ) ).has( openedId ); attempt++ ) {
			assert.ok( attempt < 40, "deleting an entry removes its folder" );
			await gallery.waitForTimeout( 50 );
		}
		assert.equal( ( await entryFolders( firstSite ) ).size, savesPerSite - 1 );

		await gallery.goto( `${extensionOrigin}/gallery/gallery.html#project/${firstSite}` );
		await gallery.waitForSelector( ".projectSection" );
		await gallery.getByRole( "button", { name: "Delete site" } ).click();
		await gallery.getByRole( "button", { name: "Yes, delete" } ).click();
		for ( let attempt = 0; ( await entryFolders( firstSite ) ).size > 0; attempt++ ) {
			assert.ok( attempt < 40, "deleting a site removes its folder" );
			await gallery.waitForTimeout( 50 );
		}
		assert.equal( ( await entryFolders( secondSite ) ).size, savesPerSite );
		assert.equal(
			( await gallery.evaluate<IndexRead>( indexReadScript ) ).count,
			savesPerSite
		);

		await styleTools.view( "Home" );
		await styleTools( `byText( "button", "Reset" ).click();` );
		for (
			let attempt = 0;
			( await opfsPaths() ).some( ( path ) => path.startsWith( "pending/" ) );
			attempt++
		) {
			assert.ok( attempt < 40, "Reset clears the pending files" );
			await page.waitForTimeout( 50 );
		}
	},
	"capture-fidelity.html",
	120_000
);
