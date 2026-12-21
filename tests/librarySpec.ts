import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runTest } from "./harness.ts";

await runTest(
	"librarySpec",
	async ( { page, extensionOrigin, settle, drag, openStyleTools } ) => {
		const styleTools = await openStyleTools();
		const clickAndWaitFor = ( button: string, done: RegExp ) =>
			styleTools( `
				( await waitFor( () => byText( "button", ${JSON.stringify( button )} ) ) ).click();
				await waitFor( () => ${done}.test( document.body.innerText ) );
			` );

		const cta = await page.locator( ".cta" ).boundingBox();
		if ( !cta ) throw new Error( "No .cta" );
		await page.keyboard.press( "c" );
		await page.mouse.move( cta.x + cta.width / 2, cta.y + cta.height / 2 );
		await settle();
		await page.mouse.click( cta.x + cta.width / 2, cta.y + cta.height / 2 );
		await styleTools( `
			await waitFor( () => /Call to action/.test( document.querySelector( ".components" )?.dataset.name ?? "" ) );
			await waitFor( () => {
				const save = byText( "button", "Save to Library" );
				return save && !save.disabled ? save : null;
			}, 15000 );
		` );
		await clickAndWaitFor( "Save to Library", /Saved/ );

		await page.keyboard.press( "m" );
		await settle();
		await drag( [ 600, 420 ], [ 760, 500 ] );
		await styleTools.view( "Home" );
		await clickAndWaitFor( "Save screen", /Saved/ );

		await styleTools.view( "Tokens" );
		await styleTools(
			`await waitFor( () => document.querySelector( ".tokens h2" )?.textContent.length > 0 );`
		);
		await clickAndWaitFor( "Save to Library", /Saved/ );

		const site = new URL( page.url() ).hostname;
		const gallery = await page.context().newPage();
		await gallery.goto( `${extensionOrigin}/gallery/gallery.html#project/${site}` );
		await gallery.waitForSelector( ".projectSection" );
		assert.deepEqual(
			await gallery.locator( ".projectSection h2" ).allTextContents(),
			[ "Button 1", "Screen 1", "Tokens 1" ],
			"the project groups everything saved from the site"
		);

		await gallery.goto( `${extensionOrigin}/gallery/gallery.html#spec/${site}` );
		const spec = await gallery.locator( ".specFrame" ).getAttribute( "srcdoc" );
		if ( !spec ) throw new Error( "No spec" );
		const folder = await mkdtemp( join( tmpdir(), "styletools-spec-" ) );
		const file = join( folder, "spec.html" );
		await writeFile( file, spec );

		const offline = await page.context().newPage();
		await page.context().setOffline( true );
		await offline.goto( `file://${file}` );
		assert.equal( await offline.title(), `${site} spec` );
		assert.match(
			await offline.locator( "nav.toc" ).innerText(),
			/Components 1[\s\S]*Screens 1/,
			"the spec lists what's inside"
		);
		const previews = offline.locator( "#components iframe.preview" );
		assert.ok( await previews.count() >= 2, "every state and the anatomy are previewed" );
		const firstPreview = offline.frames().find( ( frame ) =>
			frame !== offline.mainFrame() && frame.url().startsWith( "about:srcdoc" )
		);
		if ( !firstPreview ) throw new Error( "No preview frame" );
		await firstPreview.waitForSelector( "a, button, [class]" );
		assert.match(
			await firstPreview.evaluate<string>( "document.body.innerText" ),
			/Call to action/,
			"component previews render offline"
		);
		assert.match(
			( await offline.locator( "#components img.picture" ).getAttribute( "src" ) ) ?? "",
			/^data:image\/png/,
			"the component image is embedded"
		);
		assert.equal(
			await offline.locator( "#screens svg.annotations rect" ).count(),
			1,
			"the screen keeps the measurement as an annotation"
		);
		assert.match(
			( await offline.locator( "#screens img" ).getAttribute( "src" ) ) ?? "",
			/^data:image\/png/
		);
		await page.context().setOffline( false );
	},
	"page.html"
);
