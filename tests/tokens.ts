import assert from "node:assert/strict";
import { openTestSession } from "./harness.ts";

type Row = { path: string; name: string; value: string; uses: number; group: string };

const session = await openTestSession( "tokens-v4.html" );
const timeout = setTimeout( () => {
	console.error( "timeout tokens" );
	void session.close().finally( () => process.exit( 1 ) );
}, 120_000 );

try {
	const { page, fixtureOrigin, openStyleTools, inPanel, settle } = session;
	const inStyleTools = await openStyleTools();

	const readTokens = async ( expectedFramework: string ) => {
		await inStyleTools.view( "Tokens" );
		return inStyleTools<{ heading: string; hidden: string; rows: Row[] }>( `
			const isReady = () =>
				document.querySelector( ".tokens h2" )?.textContent.includes( ${
			JSON.stringify( expectedFramework )
		} )
				&& document.querySelector( ".tokenRow" );
			for ( let attempt = 0; attempt < 200 && !isReady(); attempt++ ) {
				await new Promise( ( resolve ) => setTimeout( resolve, 50 ) );
			}
			if ( !isReady() ) throw new Error( "Tokens did not load: " + document.body.innerText );
			return {
				heading: document.querySelector( ".tokens h2" ).textContent,
				hidden: document.querySelector( ".tokens .switch" )?.textContent.trim() ?? "",
				rows: [ ...document.querySelectorAll( ".tokenRow:not(.suggestionRow)" ) ].map( ( row ) => ( {
					path: row.querySelector( ".tokenPath" ).textContent,
					name: row.title,
					value: row.querySelector( ".tokenValue" )?.textContent ?? row.querySelector( ".valueInput" ).value,
					uses: parseInt( row.querySelector( "button" ).textContent, 10 ),
					group: row.closest( "section" ).getAttribute( "aria-label" )
				} ) )
			};
		` );
	};

	const usesOf = ( rows: Row[] ) =>
		Object.fromEntries( rows.map( ( { path, uses } ) => [ path, uses ] ) );

	const v4 = await readTokens( "Tailwind v4" );
	assert.ok(
		v4.rows.every( ( { name } ) =>
			!name.startsWith( "--tw-" ) && !name.startsWith( "--default-" )
		),
		"Tailwind internals are hidden"
	);
	assert.match( v4.hidden, /\d+ Tailwind internals hidden/ );
	assert.deepEqual( usesOf( v4.rows ), {
		"color / blue / 500": 2,
		"color / blue / 600": 1,
		"color / gray / 200": 1,
		"color / white": 2,
		"font / sans": 1,
		spacing: 3,
		"text / sm": 2,
		"text / sm / line-height": 2,
		"text / xl": 1,
		"font-weight / semibold": 2,
		"radius / lg": 3,
		"shadow / md": 1
	}, "Tailwind v4 lists only design tokens, with usage counts" );
	const groupOf = ( rows: Row[], path: string ) =>
		rows.find( ( row ) => row.path === path )?.group;
	assert.equal( groupOf( v4.rows, "color / blue / 500" ), "Colors" );
	assert.equal( groupOf( v4.rows, "text / sm" ), "Typography" );
	assert.equal( groupOf( v4.rows, "spacing" ), "Spacing" );
	assert.equal( groupOf( v4.rows, "radius / lg" ), "Radius" );
	assert.equal( groupOf( v4.rows, "shadow / md" ), "Shadows" );

	const exported = await inStyleTools<{ css: string; json: unknown }>( `
		const select = document.querySelector( '[aria-label="Export format"]' );
		const copyButton = byText( ".exportBar button", "Copy" );
		const readExport = async ( format ) => {
			select.value = format;
			select.dispatchEvent( new Event( "change" ) );
			let copied = "";
			navigator.clipboard.writeText = async ( text ) => { copied = text; };
			copyButton.click();
			await waitFor( () => copied );
			return copied;
		};
		return { css: await readExport( "tailwind" ), json: JSON.parse( await readExport( "w3c" ) ) };
	` );
	assert.match( exported.css, /^@theme \{\n/ );
	assert.match( exported.css, /\n\t--color-blue-500: oklch\(62\.3% 0\.214 259\.815\);\n/ );
	assert.match( exported.css, /\n\t--text-sm--line-height: calc\(1\.25 \/ 0\.875\);\n/ );
	assert.doesNotMatch( exported.css, /--tw-/ );
	assert.deepEqual(
		( exported.json as { color: { blue: Record<string, unknown> } } ).color.blue["500"],
		{ $type: "color", $value: "#2b7fff" },
		"the W3C export nests tokens by path"
	);

	const overlayPixel = ( x: number, y: number ) =>
		inPanel<number[]>( `
			const canvas = panel.querySelector( "canvas.overlay" );
			const scale = canvas.width / canvas.clientWidth;
			return [ ...canvas.getContext( "2d" ).getImageData( ${x} * scale, ${y} * scale, 1, 1 ).data ];
		` );
	await inStyleTools( `
		[ ...document.querySelectorAll( ".tokenRow" ) ]
			.find( ( row ) => row.title === "--color-blue-500" )
			.querySelector( "button" )
			.click();
		return true;
	` );
	await settle();
	const box = await page.locator( "#secondary" ).boundingBox();
	if ( !box ) throw new Error( "No secondary button" );
	const edge = await overlayPixel( box.x + box.width / 2, box.y + 0.5 );
	assert.ok(
		( edge[0] ?? 0 ) > 200 && ( edge[1] ?? 255 ) < 110,
		`Show on page outlines every element using the token (${JSON.stringify( edge )})`
	);
	await inStyleTools( `
		[ ...document.querySelectorAll( ".tokenRow" ) ]
			.find( ( row ) => row.title === "--color-blue-500" )
			.querySelector( "button" )
			.click();
		return true;
	` );
	await settle();
	assert.ok(
		( await overlayPixel( box.x + box.width / 2, box.y + 0.5 ) )[3] === 0,
		"clicking it again clears it"
	);

	await page.goto( `${fixtureOrigin}/tokens-v3.html` );
	await settle();
	const v3 = await readTokens( "Tailwind v3" );
	assert.deepEqual( usesOf( v3.rows ), {
		"color / blue / 500": 3,
		"color / blue / 600": 1,
		"color / white": 2,
		"color / arbitrary / #123456": 1,
		"spacing / 4": 2,
		"spacing / 6": 2,
		"spacing / 8": 1,
		"text / sm": 2,
		"font-weight / semibold": 1,
		"radius / lg": 3,
		"shadow / md": 1
	}, "Tailwind v3 tokens come from the utility classes in use" );

	await page.goto( `${fixtureOrigin}/tokens-bootstrap.html` );
	await settle();
	const bootstrap = await readTokens( "Bootstrap" );
	assert.match( bootstrap.hidden, /3 Bootstrap internals hidden/ );
	assert.deepEqual(
		usesOf( bootstrap.rows )["color / primary"],
		2,
		"usage flows through aliases"
	);
	assert.ok( bootstrap.rows.every( ( { name } ) => !name.startsWith( "--bs-btn" ) ) );
	assert.ok(
		await inStyleTools<boolean>(
			`return document.body.innerText.includes( '[data-bs-theme="dark"]: #6ea8fe' );`
		),
		"other themes show as modes"
	);

	await page.goto( `${fixtureOrigin}/tokens-shadcn.html` );
	await settle();
	const shadcn = await readTokens( "shadcn" );
	assert.equal(
		groupOf( shadcn.rows, "color / background" ),
		"Colors",
		"HSL triplets are colors"
	);
	assert.equal( usesOf( shadcn.rows )["color / primary"], 1 );

	await page.goto( `${fixtureOrigin}/tokens-open-props.html` );
	await settle();
	const openProps = await readTokens( "Open Props" );
	assert.equal( openProps.heading, "Open Props" );
	assert.match( openProps.hidden, /1 Open Props internals hidden/ );
	assert.deepEqual( usesOf( openProps.rows ), {
		"size / 2": 2,
		"size / 3": 3,
		"size / 5": 1,
		"font / size / 3": 1,
		"radius / 2": 1,
		"radius / round": 2,
		"ease / 3": 2,
		"shadow / 2": 1,
		"shadow / color": 1,
		"shadow / strength": 1,
		"color / gray / 0": 1,
		"color / gray / 9": 1,
		"color / indigo / 0": 2,
		"color / indigo / 7": 2
	}, "Open Props colors file under color, hue and step" );

	await page.goto( `${fixtureOrigin}/tokens-radix.html` );
	await settle();
	const radix = await readTokens( "Radix Colors" );
	assert.equal( radix.heading, "Radix Colors" );
	assert.match( radix.hidden, /2 Radix internals hidden/ );
	assert.deepEqual( usesOf( radix.rows ), {
		"color / blue / 9": 2,
		"color / blue / 10": 2,
		"color / slate / 1": 1,
		"color / slate / 11": 1,
		"color / slate / 12": 1,
		"color / slate / a3": 1
	}, "Radix steps and alpha steps file under color, hue and step" );

	await page.goto( `${fixtureOrigin}/tokens-obfuscated.html` );
	await settle();
	await readTokens( "No framework detected" );
	type SuggestionRow = { label: string; names: string[]; uses: number };
	const suggestions = await inStyleTools<SuggestionRow[]>( `
		const rows = () => [ ...document.querySelectorAll( "[aria-label='Suggestions'] .suggestionRow" ) ];
		await waitFor( () => rows().length === 3 && rows().some( ( row ) => /Blue/.test( row.textContent ) ), 5000 );
		return rows().map( ( row ) => ( {
			label: row.querySelector( ".suggestionLabel" ).textContent,
			names: [ ...row.querySelectorAll( "details .tokenPath" ) ].map( ( name ) => name.textContent ),
			uses: parseInt( row.querySelector( ".countButton" ).textContent, 10 )
		} ) );
	` );
	assert.deepEqual(
		Object.fromEntries(
			suggestions.map( ( { label, names, uses } ) => [ label, { names, uses } ] )
		),
		{
			"Blue 500": { names: [ "--a1", "--k9" ], uses: 4 },
			"16px": { names: [ "--_x9", "--z2" ], uses: 4 },
			White: { names: [ "--q" ], uses: 1 }
		},
		"unclear variables group by value, counted by distinct elements, clear and unused ones left out"
	);
	await inStyleTools( `
		[ ...document.querySelectorAll( ".suggestionRow" ) ]
			.find( ( row ) => /Blue/.test( row.textContent ) )
			.querySelector( ".countButton" )
			.click();
		return true;
	` );
	await settle();
	const linkBox = await page.locator( "#link" ).boundingBox();
	if ( !linkBox ) throw new Error( "No link" );
	const linkEdge = await overlayPixel( linkBox.x + linkBox.width / 2, linkBox.y + 0.5 );
	assert.ok(
		( linkEdge[0] ?? 0 ) > 200 && ( linkEdge[1] ?? 255 ) < 110,
		`a suggestion shows every element using any of its variables (${
			JSON.stringify( linkEdge )
		})`
	);
	const suggestedCss = await inStyleTools<string>( `
		const select = document.querySelector( '[aria-label="Export format"]' );
		select.value = "css";
		select.dispatchEvent( new Event( "change" ) );
		byText( ".exportBar label", "Use suggested names" ).querySelector( "input" ).click();
		let copied = "";
		navigator.clipboard.writeText = async ( text ) => { copied = text; };
		byText( ".exportBar button", "Copy" ).click();
		await waitFor( () => copied );
		return copied;
	` );
	assert.match( suggestedCss, /\n\t--color-blue-500: #3b82f6;\n/ );
	assert.match( suggestedCss, /\n\t--brand: #3b82f6;\n/ );
	assert.doesNotMatch(
		suggestedCss,
		/--k9|--a1/,
		"members export once, under the suggested name"
	);

	await page.goto( `${fixtureOrigin}/tokens-v4.html` );
	await settle();
	await readTokens( "Tailwind v4" );
	await inStyleTools( `byText( ".viewTab", "Inspect" ).click(); return true;` );
	await page.keyboard.press( "v" );
	const button = await page.locator( "#secondary" ).boundingBox();
	if ( !button ) throw new Error( "No secondary button" );
	await page.mouse.move( button.x + 4, button.y + 4 );
	await settle();
	await page.mouse.click( button.x + 4, button.y + 4 );
	const fill = await inStyleTools<string>( `
		await waitFor( () => document.querySelector( ".tokenChip" ) );
		return [ ...document.querySelectorAll( ".tokenChip" ) ].map( ( chip ) => chip.textContent ).join( " " );
	` );
	assert.match( fill, /color\/blue\/500/, "Inspect names the fill's token" );
	assert.match( fill, /radius\/lg/, "Inspect names the radius token" );

	await page.goto( `${fixtureOrigin}/tokens-preferred.html` );
	await settle();
	await readTokens( "No framework detected" );
	await inStyleTools( `byText( ".viewTab", "Inspect" ).click(); return true;` );
	await page.keyboard.press( "v" );
	const brandButton = await page.locator( "#brandButton" ).boundingBox();
	if ( !brandButton ) throw new Error( "No brand button" );
	const clickBrandButton = async () => {
		await page.mouse.move( brandButton.x + 4, brandButton.y + 4 );
		await settle();
		await page.mouse.click( brandButton.x + 4, brandButton.y + 4 );
	};
	const fillChipAfter = async ( expected: string ) =>
		inStyleTools<string>( `
			const fillChip = () => document.querySelector( ".tokenChip" )?.textContent ?? "";
			await waitFor( () => fillChip().includes( ${JSON.stringify( expected )} ), 5000 );
			return fillChip();
		` );
	await clickBrandButton();
	assert.equal(
		await fillChipAfter( "color/button-fill" ),
		"color/button-fill",
		"the token the rule names wins over a more used one with the same value"
	);
	await page.evaluate( `
		const style = document.createElement( "style" );
		style.textContent = ".brand { background: var(--danger); }";
		document.head.append( style );
	` );
	await clickBrandButton();
	assert.equal(
		await fillChipAfter( "color/danger" ),
		"color/danger",
		"Inspect follows the rule when it names another token"
	);

	console.log( "pass tokens" );
} finally {
	clearTimeout( timeout );
	await session.close();
}
