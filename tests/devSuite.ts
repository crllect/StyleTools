import assert from "node:assert/strict";
import { runTest } from "./harness.ts";

await runTest(
	"devSuite",
	async ( { page, fixtureOrigin, extensionOrigin, openStyleTools } ) => {
		await page.evaluate( "window.fill()" );
		const styleTools = await openStyleTools();
		const siteText = async ( pattern: RegExp ) =>
			styleTools<string>( `
				( await waitFor( () => byText( "button", "Refresh" ) ) ).click();
				for ( let attempt = 0; attempt < 80; attempt++ ) {
					const text = document.body.innerText.replace( /\\s+/g, " " );
					if ( ${pattern}.test( text ) ) return text;
					await new Promise( ( resolve ) => setTimeout( resolve, 100 ) );
				}
				return document.body.innerText.replace( /\\s+/g, " " );
			` );
		const editInput = ( label: string, value: string ) =>
			styleTools( `
				const input = await waitFor( () => document.querySelector( ${
				JSON.stringify( `input[aria-label="${label}"]` )
			} ) );
				input.value = ${JSON.stringify( value )};
				input.dispatchEvent( new Event( "change", { bubbles: true } ) );
			` );
		const confirmIn = ( section: string, label: string ) =>
			styleTools( `
				await new Promise( ( resolve ) => setTimeout( resolve, 600 ) );
				const scope = await waitFor( () => document.querySelector( ${
				JSON.stringify( `[aria-label="${section}"]` )
			} ) );
				[ ...scope.querySelectorAll( "button" ) ].find( ( candidate ) => candidate.textContent.trim() === ${
				JSON.stringify( label )
			} ).click();
				const yes = await waitFor( () => [ ...scope.querySelectorAll( "button.dangerButton" ) ].find( ( candidate ) => /^Yes/.test( candidate.textContent.trim() ) ) );
				yes.click();
			` );
		const contents = () =>
			page.evaluate<Record<string, number | string>>( "window.contents()" );

		await page.evaluate(
			`localStorage.setItem( "long-key-${"k".repeat( 20 )}", "${"x".repeat( 600 )}" )`
		);
		await styleTools.view( "Site" );
		const listed = await siteText( /Service workers 1/i );
		assert.deepEqual(
			await styleTools<string[]>( `
				const limit = document.documentElement.clientWidth + 1;
				return [ ...document.querySelectorAll( "[aria-label='Site data'] button, [aria-label='Site data'] input" ) ]
					.filter( ( element ) => element.getBoundingClientRect().right > limit )
					.map( ( element ) => element.outerHTML.slice( 0, 60 ) );
			` ),
			[],
			"long values never push buttons or fields past the panel"
		);
		assert.match( listed, /Local storage 2 theme/i );
		assert.match( listed, /Session storage 1 draft/i );
		assert.match( listed, /IndexedDB 1 app v1 Delete database items - 2 records - key id/i );
		assert.match( listed, /Cache storage 1 v1 .*\/one\.json/i );
		assert.match( listed, /Origin private files 1 New file New folder Upload notes\.txt 8 B/i );
		assert.match( listed, /Service workers 1 .*\/ activated/i );
		assert.match( listed, /Storage buckets 1 drafts/i );

		await editInput( "local theme", "light" );
		await editInput( "session draft", "edited" );
		await editInput( "items 1", "{\"id\":1,\"title\":\"Edited\"}" );
		await page.waitForTimeout( 300 );
		assert.deepEqual(
			await page.evaluate( `( async () => {
				const database = await new Promise( ( resolve ) => {
					const open = indexedDB.open( "app" );
					open.onsuccess = () => resolve( open.result );
				} );
				const record = await new Promise( ( resolve ) => {
					const get = database.transaction( "items" ).objectStore( "items" ).get( 1 );
					get.onsuccess = () => resolve( get.result );
				} );
				database.close();
				return [ localStorage.getItem( "theme" ), sessionStorage.getItem( "draft" ), record.title ];
			} )()` ),
			[ "light", "edited", "Edited" ],
			"local, session and IndexedDB values are edited in place"
		);

		await editInput( "cookie session", "xyz" );
		await page.waitForTimeout( 300 );
		assert.equal(
			await page.evaluate( "document.cookie" ),
			"session=xyz",
			"cookies are edited"
		);

		await confirmIn( "Local storage", "Clear" );
		await confirmIn( "Session storage", "Clear" );
		await confirmIn( "app items", "Clear" );
		await confirmIn( "Cache storage", "Delete cache" );
		await styleTools( `
			( await waitFor( () => [ ...document.querySelectorAll( ".fileRow" ) ].find( ( row ) => /notes\.txt/.test( row.textContent ) ) ) ).click();
		` );
		await confirmIn( "Origin private files", "Delete" );
		await confirmIn( "Storage buckets", "Delete" );
		await confirmIn( "Cookies", "Delete" );
		await siteText( /Cache storage 0/i );
		const cleared = await contents();
		assert.deepEqual(
			{
				local: cleared.local,
				session: cleared.session,
				caches: cleared.caches,
				files: cleared.files,
				buckets: cleared.buckets,
				cookie: cleared.cookie
			},
			{ local: 0, session: 0, caches: 0, files: 0, buckets: 0, cookie: "" },
			"each kind is cleared from its own section"
		);

		await page.evaluate( "window.fill()" );
		await siteText( /Service workers 1/i );
		await styleTools( `
			( await waitFor( () => byText( "button", "Reset this site" ) ) ).click();
			( await waitFor( () => byText( "button", "Yes, reset" ) ) ).click();
		` );
		await page.waitForTimeout( 2500 );
		assert.deepEqual(
			await contents(),
			{
				local: 0,
				session: 0,
				cookie: "",
				databases: 0,
				caches: 0,
				files: 0,
				workers: 0,
				buckets: 0
			},
			"Reset leaves the origin empty"
		);

		const settings = await page.context().newPage();
		await settings.goto( `chrome://extensions/?id=${new URL( extensionOrigin ).host}` );
		await settings.locator( "#allow-user-scripts" ).click();
		await settings.close();
		await styleTools.view( "Scripts" );
		await styleTools( `
			( await waitFor( () => document.querySelector( "[aria-label='This site'] .groupHeader button" ) ) ).click();
			const editor = await waitFor( () => document.querySelector( "textarea.scriptEditor" ) );
			editor.value = ${
			JSON.stringify(
				"// ==UserScript==\n// @name Outline storage\n// @match *://localhost/storage.html*\n// @run-at document-start\n// ==/UserScript==\nGM_addStyle( 'body { outline: 5px solid rgb(255, 0, 0); }' );\n"
			)
		};
			editor.dispatchEvent( new Event( "input", { bubbles: true } ) );
			const mirror = document.querySelector( ".codeEditorText" );
			if ( mirror.textContent !== editor.value + "\\n" ) throw new Error( "the highlighted copy follows the code" );
			for ( const kind of [ "function", "property", "string", "comment" ] ) {
				if ( !( CSS.highlights.get( "script-" + kind )?.size > 0 ) ) throw new Error( "no " + kind + " highlight" );
			}
			if ( mirror.scrollHeight !== editor.scrollHeight || mirror.clientWidth !== editor.clientWidth ) {
				throw new Error( "the highlighted copy wraps like the code: " + [ mirror.scrollHeight, editor.scrollHeight, mirror.clientWidth, editor.clientWidth ] );
			}
			const saved = editor.value;
			editor.focus();
			editor.setSelectionRange( saved.length, saved.length );
			editor.dispatchEvent( new KeyboardEvent( "keydown", { key: "Tab", bubbles: true, cancelable: true } ) );
			if ( editor.value !== saved + "\\t" || mirror.textContent !== editor.value + "\\n" ) throw new Error( "Tab inserts a tab and repaints" );
			document.execCommand( "undo" );
			if ( editor.value !== saved ) throw new Error( "Tab can be undone" );
			byText( "button", "Save script" ).click();
			await waitFor( () => /Outline storage/.test( document.querySelector( "[aria-label='This site']" )?.innerText ?? "" ) );
		` );
		await page.goto( `${fixtureOrigin}/storage.html` );
		await page.waitForTimeout( 500 );
		assert.equal(
			await page.evaluate( "getComputedStyle( document.body ).outlineStyle" ),
			"solid",
			"a userscript's GM_addStyle applies on a matching page"
		);
		await page.goto( `${fixtureOrigin}/page.html` );
		await page.waitForTimeout( 500 );
		assert.equal(
			await page.evaluate( "getComputedStyle( document.body ).outlineStyle" ),
			"none",
			"and not on others"
		);
	},
	"storage.html"
);
