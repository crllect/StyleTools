import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { inflateRawSync } from "node:zlib";
import type { Page } from "playwright";
import { runTest } from "./harness.ts";
import { imageDifference } from "./imageDifference.ts";

type UnzippedFile = { name: string; data: Uint8Array };

const unzip = ( archive: Uint8Array ): UnzippedFile[] => {
	const view = new DataView( archive.buffer, archive.byteOffset, archive.byteLength );
	const end = archive.length - 22;
	assert.equal( view.getUint32( end, true ), 0x06054b50, "the zip ends with its directory" );
	let cursor = view.getUint32( end + 16, true );
	return Array.from( { length: view.getUint16( end + 10, true ) }, () => {
		const method = view.getUint16( cursor + 10, true );
		const crc = view.getUint32( cursor + 16, true );
		const packedSize = view.getUint32( cursor + 20, true );
		const nameLength = view.getUint16( cursor + 28, true );
		const offset = view.getUint32( cursor + 42, true );
		const name = new TextDecoder().decode(
			archive.subarray( cursor + 46, cursor + 46 + nameLength )
		);
		const bodyStart = offset
			+ 30
			+ view.getUint16( offset + 26, true )
			+ view.getUint16( offset + 28, true );
		const body = archive.subarray( bodyStart, bodyStart + packedSize );
		const data = method === 8 ? new Uint8Array( inflateRawSync( body ) ) : body;
		assert.equal( Bun.hash.crc32( data ), crc, `${name} matches its checksum` );
		cursor += 46 + nameLength;
		return { name, data };
	} );
};

const textOf = ( file: UnzippedFile | undefined ) => new TextDecoder().decode( file?.data );

const pngSizeOf = ( png: Uint8Array ) => {
	const view = new DataView( png.buffer, png.byteOffset, png.byteLength );
	return { width: view.getUint32( 16 ), height: view.getUint32( 20 ) };
};

const downloadOf = async ( page: Page, label: string | RegExp ) => {
	const [ download ] = await Promise.all( [
		page.waitForEvent( "download", { timeout: 30_000 } ),
		page.getByRole( "button", { name: label } ).click()
	] );
	return {
		name: download.suggestedFilename(),
		data: new Uint8Array( await readFile( await download.path() ) )
	};
};

const leafTokensOf = ( group: unknown ): number =>
	typeof group !== "object" || group === null
		? 0
		: "$value" in group
		? 1
		: Object.values( group ).reduce<number>(
			( total, child ) => total + leafTokensOf( child ),
			0
		);

const tileInset = 24;

await runTest(
	"libraryExports",
	async ( { page, extensionOrigin, settle, openStyleTools } ) => {
		const styleTools = await openStyleTools();
		const cta = await page.locator( ".cta" ).boundingBox();
		if ( !cta ) throw new Error( "No .cta" );
		await page.keyboard.press( "c" );
		await page.mouse.move( cta.x + cta.width / 2, cta.y + cta.height / 2 );
		await settle();
		await page.mouse.click( cta.x + cta.width / 2, cta.y + cta.height / 2 );
		await styleTools( `
			await waitFor( () => /Call to action/.test( document.querySelector( ".components" )?.dataset.name ?? "" ) );
			const save = await waitFor( () => {
				const button = byText( "button", "Save to Library" );
				return button && !button.disabled ? button : null;
			}, 15000 );
			save.click();
			await waitFor( () => /Saved/.test( document.body.innerText ) );
		` );
		await styleTools.view( "Tokens" );
		await styleTools( `
			await waitFor( () => document.querySelector( ".tokens h2" )?.textContent.length > 0 );
			( await waitFor( () => byText( "button", "Save to Library" ) ) ).click();
			await waitFor( () => /Saved/.test( document.body.innerText ) );
		` );

		const site = new URL( page.url() ).hostname;
		const gallery = await page.context().newPage();
		await gallery.goto( `${extensionOrigin}/gallery/gallery.html#project/${site}` );
		const item = gallery.locator( ".projectSection .libraryItem" ).first();
		await item.waitFor();
		const name = await item.getAttribute( "aria-label" ) ?? "";
		const entryId = await item.getAttribute( "data-id" );
		const slug = name.toLowerCase().replace( /[^a-z\d]+/g, "-" ).replace( /^-|-$/g, "" );

		const tokensJson = await downloadOf( gallery, "Tokens JSON" );
		const tokenCount = leafTokensOf( JSON.parse( textOf( tokensJson ) ) );
		assert.ok( tokenCount > 0, "the fixture has tokens" );

		const markdown = await downloadOf( gallery, "Download Markdown" );
		assert.equal( markdown.name, `${site}-handoff.md` );
		const handoff = textOf( markdown );
		assert.ok( handoff.startsWith( `# ${site}\n` ), "the handoff starts with the site" );
		assert.match( handoff, /^## Tokens$/m );
		assert.match( handoff, /^## Components$/m );
		assert.ok( handoff.includes( `\n### ${name}\n` ), "the component has its own heading" );
		assert.equal(
			handoff.match( /^```css$/gm )?.length ?? 0,
			1 + ( handoff.match( /^#### /gm )?.length ?? 0 )
		);
		assert.equal( handoff.match( /^```html$/gm )?.length, 1 );
		const tokensSection = handoff.slice(
			handoff.indexOf( "## Tokens" ),
			handoff.indexOf( "## Components" )
		);
		assert.equal(
			tokensSection.match( /^\| `/gm )?.length,
			tokenCount,
			"every exported token has a row"
		);

		const code = await downloadOf( gallery, "Download code" );
		assert.equal( code.name, `${site}-components.zip` );
		const bundle = unzip( code.data );
		const names = new Set( bundle.map( ( file ) => file.name ) );
		for (
			const expected of [
				`${slug}/${slug}.css`,
				`${slug}/${slug}.html`,
				"index.js",
				"tokens.css",
				"tokens.json"
			]
		) {
			assert.ok(
				names.has( expected ),
				`the bundle has ${expected}: ${[ ...names ].join( ", " )}`
			);
		}
		const jsx = bundle.find( ( file ) =>
			file.name.startsWith( `${slug}/` ) && file.name.endsWith( ".jsx" )
		);
		assert.ok( jsx, "the component has a JSX file" );
		const transpiler = new Bun.Transpiler( { loader: "jsx" } );
		assert.doesNotThrow( () => transpiler.transformSync( textOf( jsx ) ), "the JSX parses" );
		assert.match( textOf( jsx ), new RegExp( `^import "\\./${slug}\\.css";` ) );
		const referenced = [
			...[
				...textOf( bundle.find( ( file ) => file.name === `${slug}/${slug}.css` ) )
					.matchAll( /url\(\s*["']?(assets\/[^"')]+)/g )
			]
				.map( ( [ , path ] ) => `${slug}/${path}` ),
			...[ ...textOf( jsx ).matchAll( /from "\.\/(assets\/[^"]+)"/g ) ].map( ( [ , path ] ) =>
				`${slug}/${path}`
			)
		];
		for ( const path of referenced ) assert.ok( names.has( path ), `${path} is in the bundle` );
		assert.match(
			textOf( bundle.find( ( file ) => file.name === "index.js" ) ),
			new RegExp( `from "\\./${slug}/` )
		);

		await gallery.getByRole( "checkbox", { name: "Page background" } ).check();
		const images = await downloadOf( gallery, /^Component images/ );
		assert.equal( images.name, `${site}-images.zip` );
		const imageFiles = unzip( images.data );
		await gallery
			.getByText( `Saved ${imageFiles.length} images`, { exact: true } )
			.waitFor( { timeout: 5000 } );

		await gallery.goto( `${extensionOrigin}/gallery/gallery.html#entry/${entryId}` );
		const tiles = gallery.locator( "section[aria-label=\"States\"] iframe[data-state]" );
		await tiles.first().waitFor();
		const states = await Promise.all(
			( await tiles.all() ).map( ( tile ) => tile.getAttribute( "data-state" ) )
		);
		assert.deepEqual(
			imageFiles.map( ( file ) => file.name ).sort(),
			states
				.flatMap( ( state ) => [ `${slug}-${state}.png`, `${slug}-${state}.svg` ] )
				.sort(),
			"one PNG and one SVG per state"
		);
		const png = imageFiles.find( ( file ) => file.name === `${slug}-default.png` );
		if ( !png ) throw new Error( "No default PNG" );
		const { width, height } = pngSizeOf( png.data );
		const root = { width: width / 2 - tileInset * 2, height: height / 2 - tileInset * 2 };
		assert.ok( root.width > 0 && root.height > 0, "PNGs are drawn at 2x around the padding" );
		assert.match(
			textOf( imageFiles.find( ( file ) => file.name === `${slug}-default.svg` ) ),
			/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="\d+" height="\d+"[^>]*><foreignObject/
		);

		const tileDocument = await gallery
			.locator( "section[aria-label=\"States\"] iframe[data-state=\"default\"]" )
			.getAttribute( "srcdoc" );
		if ( !tileDocument ) throw new Error( "No default tile" );
		const viewer = await page.context().newPage();
		const viewerSession = await page.context().newCDPSession( viewer );
		await viewerSession.send( "Emulation.setDeviceMetricsOverride", {
			width: width / 2,
			height: height / 2,
			deviceScaleFactor: 2,
			mobile: false
		} );
		await viewer.setContent( tileDocument );
		await viewer.evaluate( () => document.fonts.ready );
		const tileRoot = await viewer.locator( "body > :first-child" ).boundingBox();
		assert.deepEqual(
			tileRoot && {
				x: tileRoot.x,
				y: tileRoot.y,
				width: Math.ceil( tileRoot.width ),
				height: Math.ceil( tileRoot.height )
			},
			{ x: tileInset, y: tileInset, ...root },
			"the PNG is the component plus the tile padding"
		);
		const tileShot = Buffer.from(
			( await viewerSession.send( "Page.captureScreenshot", { format: "png" } ) ).data,
			"base64"
		);
		const difference = await imageDifference( viewer, tileShot, Buffer.from( png.data ), {
			tolerance: 24,
			maxShift: 1
		} );
		await viewer.close();
		assert.ok(
			difference.sameSize && difference.differing <= difference.pixels * 0.02,
			`the default PNG matches its tile at 2x: ${JSON.stringify( difference )}`
		);
	},
	"page.html",
	120_000
);
