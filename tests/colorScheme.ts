import assert from "node:assert/strict";
import { eventually, runTest } from "./harness.ts";

await runTest(
	"colorScheme",
	async ( { page, settle, openStyleTools } ) => {
		const styleTools = await openStyleTools();
		const look = () =>
			page.evaluate<[ string, string, string, number ]>( `[
				getComputedStyle( document.getElementById( "box" ) ).backgroundColor,
				document.getElementById( "reading" ).textContent,
				getComputedStyle( document.documentElement ).colorScheme,
				window.changes
			]` );
		const backgrounds = { light: "rgb(255, 255, 255)", dark: "rgb(0, 0, 0)" };
		const [ , system ] = await look();
		if ( system !== "light" && system !== "dark" ) throw new Error( `Unexpected ${system}` );
		const flipped = system === "dark" ? "light" : "dark";
		const light = backgrounds.light;
		const dark = backgrounds.dark;

		assert.deepEqual( await look(), [ backgrounds[system], system, "light dark", 0 ] );

		const green = "rgb(0, 128, 0)";
		const remoteColors = { light: "rgb(0, 0, 160)", dark: "rgb(200, 0, 0)" };
		const localBackground = "rgb(9, 9, 9)";
		const flippedRule = ( selector: string ) =>
			`@media (prefers-color-scheme: ${flipped}) { ${selector} { color: ${green}; } }`;
		const colorOf = ( find: string ) => () =>
			page.evaluate<string>( `getComputedStyle( ${find} ).color` );
		const remoteLook = () =>
			page.evaluate<[ string, string ]>( `[
				getComputedStyle( document.getElementById( "remote" ) ).color,
				getComputedStyle( document.getElementById( "remote" ) ).backgroundColor
			]` );
		const leftovers = () =>
			page.evaluate<[ number, number ]>( `[
				document.querySelectorAll( "[data-st-scheme]" ).length,
				[ ...document.styleSheets ].filter( ( sheet ) => sheet.disabled ).length
			]` );
		assert.deepEqual(
			await remoteLook(),
			[ remoteColors[system], localBackground ],
			"the cross-origin sheet applies and a later local sheet wins"
		);
		await page.evaluate( `
			window.prefilled = new CSSStyleSheet();
			window.prefilled.replaceSync( ${JSON.stringify( flippedRule( "#prefilled" ) )} );
		` );

		await page.keyboard.press( "d" );
		await settle();
		assert.deepEqual(
			await look(),
			[ backgrounds[flipped], flipped, flipped, 1 ],
			"D flips CSS, matchMedia (with a change event) and color-scheme"
		);
		assert.deepEqual(
			await eventually( remoteLook, ( [ color ] ) => color === remoteColors[flipped] ),
			[ remoteColors[flipped], localBackground ],
			"D flips a cross-origin sheet the page can't read, and the later local sheet still wins"
		);
		await page.evaluate( `document.adoptedStyleSheets.push( window.prefilled )` );
		assert.equal(
			await eventually(
				colorOf( `document.getElementById( "prefilled" )` ),
				( color ) => color === green,
				300
			),
			green,
			"a sheet filled before D and adopted after follows the forced scheme"
		);
		assert.equal(
			await eventually(
				() =>
					styleTools<string | null>(
						`return document.querySelector( "[aria-label='Tools'] button[aria-label='Flip light/dark']" )?.getAttribute( "aria-pressed" ) ?? null;`
					),
				( value ) => value === "true"
			),
			"true",
			"the rail shows the flip"
		);

		await page.keyboard.press( "d" );
		await settle();
		assert.deepEqual(
			await look(),
			[ backgrounds[system], system, "light dark", 2 ],
			"D again goes back"
		);
		assert.deepEqual(
			await remoteLook(),
			[ remoteColors[system], localBackground ],
			"and the cross-origin sheet with it"
		);
		assert.deepEqual( await leftovers(), [ 0, 0 ], "leaving no replacement sheet behind" );
		assert.notEqual(
			await colorOf( `document.getElementById( "prefilled" )` )(),
			green,
			"the adopted sheet goes back too"
		);

		await styleTools.view( "Page" );
		await styleTools(
			`( await waitFor( () => byText( "[aria-label='Color scheme'] button", "Light" ) ) ).click();`
		);
		await settle();
		assert.deepEqual(
			( await look() ).slice( 0, 2 ),
			[ light, "light" ],
			"the Page view forces light"
		);
		await styleTools( `byText( "[aria-label='Color scheme'] button", "Dark" ).click();` );
		await settle();
		assert.deepEqual(
			( await look() ).slice( 0, 2 ),
			[ dark, "dark" ],
			"and dark"
		);

		const flippedLabel = flipped === "dark" ? "Dark" : "Light";
		await styleTools(
			`byText( "[aria-label='Color scheme'] button", "${flippedLabel}" ).click();`
		);
		await settle();
		await page.evaluate( `
			const late = document.createElement( "style" );
			late.textContent = "@media (prefers-color-scheme: ${flipped}) { #reading { color: rgb(0, 128, 0); } }";
			document.head.append( late );
		` );
		await page.waitForTimeout( 300 );
		assert.equal(
			await page.evaluate<string>(
				`getComputedStyle( document.getElementById( "reading" ) ).color`
			),
			"rgb(0, 128, 0)",
			"styles added later follow the forced scheme"
		);

		const followed = async ( find: string, message: string ) =>
			assert.equal(
				await eventually( colorOf( find ), ( color ) => color === green, 300 ),
				green,
				message
			);
		const later = {
			inserted: `document.getElementById( "inserted" )`,
			grouped: `document.getElementById( "grouped" )`,
			adopted: `document.getElementById( "adopted" )`,
			replaced: `document.getElementById( "replaced" )`,
			inShadow:
				`document.getElementById( "shadow-host" ).shadowRoot.getElementById( "in-shadow" )`,
			closed: `window.closedParagraph`,
			nested:
				`document.getElementById( "shadow-host" ).shadowRoot.getElementById( "nested-host" ).shadowRoot.getElementById( "nested" )`
		};
		await page.evaluate( `
			const sheet = document.querySelector( "style" ).sheet;
			sheet.insertRule( ${
			JSON.stringify( flippedRule( "#inserted" ) )
		}, sheet.cssRules.length );
		` );
		await followed( later.inserted, "insertRule follows the forced scheme" );
		await page.evaluate( `
			const grouped = document.createElement( "p" );
			grouped.id = "grouped";
			document.body.append( grouped );
			[ ...document.head.querySelectorAll( "style" ) ].at( -1 ).sheet.cssRules[0]
				.insertRule( "#grouped { color: ${green}; }" );
		` );
		await followed( later.grouped, "and so does insertRule into an existing @media" );
		await page.evaluate( `
			window.pushed = new CSSStyleSheet();
			window.pushed.replaceSync( ${JSON.stringify( flippedRule( "#adopted" ) )} );
			document.adoptedStyleSheets.push( window.pushed );
		` );
		await followed( later.adopted, "a sheet pushed to adoptedStyleSheets follows" );
		await page.evaluate(
			`window.pushed.replaceSync( ${JSON.stringify( flippedRule( "#replaced" ) )} );`
		);
		await followed( later.replaced, "replaceSync on an adopted sheet follows" );

		await page.evaluate( `
			const style = document.createElement( "style" );
			style.textContent = ${JSON.stringify( flippedRule( "#in-shadow" ) )};
			document.getElementById( "shadow-host" ).shadowRoot.append( style );
		` );
		await followed( later.inShadow, "a style added to an existing shadow root follows" );
		await page.evaluate( `
			const host = document.createElement( "div" );
			document.body.append( host );
			const root = host.attachShadow( { mode: "closed" } );
			root.innerHTML = ${
			JSON.stringify( `<style>${flippedRule( "#closed" )}</style><p id="closed">closed</p>` )
		};
			window.closedParagraph = root.getElementById( "closed" );
		` );
		await followed( later.closed, "a new closed root filled through innerHTML follows" );
		await page.evaluate( `
			const root = document.getElementById( "shadow-host" ).shadowRoot;
			const link = document.createElement( "link" );
			link.rel = "stylesheet";
			link.href = "/scheme-remote.css";
			const linked = document.createElement( "p" );
			linked.id = "remote";
			root.append( link, linked );
		` );
		const linkedColor = colorOf(
			`document.getElementById( "shadow-host" ).shadowRoot.getElementById( "remote" )`
		);
		assert.equal(
			await eventually( linkedColor, ( color ) => color === remoteColors[flipped], 1000 ),
			remoteColors[flipped],
			"a link added inside a shadow root follows"
		);
		await page.evaluate( `
			const nested = document.getElementById( "shadow-host" ).shadowRoot.getElementById( "nested-host" )
				.attachShadow( { mode: "open" } );
			nested.innerHTML = ${
			JSON.stringify( `<style>${flippedRule( "#nested" )}</style><p id="nested">nested</p>` )
		};
		` );
		await followed( later.nested, "a nested shadow root follows" );

		await styleTools.view( "Home" );
		await styleTools( `byText( "[aria-label='This page'] button", "Reset" ).click();` );
		await settle();
		assert.deepEqual(
			( await look() ).slice( 0, 3 ),
			[ backgrounds[system], system, "light dark" ],
			"Reset goes back to the system scheme"
		);
		for ( const [ name, find ] of Object.entries( later ) ) {
			assert.notEqual( await colorOf( find )(), green, `Reset restores ${name}` );
		}
		assert.equal(
			await linkedColor(),
			remoteColors[system],
			"Reset restores the link inside the shadow root"
		);
		assert.deepEqual( await leftovers(), [ 0, 0 ], "Reset leaves no replacement sheet behind" );
	},
	"color-scheme.html"
);
