import assert from "node:assert/strict";
import { eventually, runTest } from "./harness.ts";
import { capturePageFromPanel } from "./pageCaptureSteps.ts";

type Box = { left: number; top: number; width: number; height: number };

type Region = Box;

const boxesScript = `( () => Object.fromEntries(
	[ ".static", ".title", ".footer", "#promo" ].map( ( selector ) => {
		const element = document.querySelector( selector );
		if ( !element ) return [ selector, null ];
		const { left, top, width, height } = element.getBoundingClientRect();
		return [ selector, { left, top, width, height } ];
	} )
) )()`;

const overlaps = ( first: Box, second: Box ) =>
	first.left < second.left + second.width
	&& second.left < first.left + first.width
	&& first.top < second.top + second.height
	&& second.top < first.top + first.height;

const covers = ( regions: Region[], box: Box ) =>
	regions.some( ( region ) =>
		region.left <= box.left + 2
		&& region.top <= box.top + 2
		&& region.left + region.width >= box.left + box.width - 2
		&& region.top + region.height >= box.top + box.height - 2
	);

await runTest(
	"siteHistory",
	async ( { page, openStyleTools, extensionOrigin, fixtureOrigin, settle } ) => {
		const styleTools = await openStyleTools();

		const profileAndCapture = async () => {
			await styleTools.view( "Record" );
			await styleTools( `
				( await waitFor( () => byText( "button", "Start recording" ), 5000 ) ).click();
				await waitFor( () => byText( "button", "Stop" ) );
			` );
			await page.waitForTimeout( 300 );
			await page.click( "#work" );
			await page.waitForTimeout( 900 );
			await styleTools( `
				byText( "button", "Stop" ).click();
				await waitFor( () => /Saved/.test( document.querySelector( "[aria-live]" )?.textContent ?? "" ), 20000 );
			` );
			await styleTools( `
				const latest = await waitFor( () => [ ...document.querySelectorAll( "label.check" ) ].find( ( label ) => label.textContent.trim() === "Latest profile" ) );
				if ( !latest.querySelector( "input" ).checked ) latest.querySelector( "input" ).click();
			` );
			await page.mouse.move( 1190, 790 );
			await settle();
			return capturePageFromPanel( styleTools );
		};

		const firstBoxes = await page.evaluate<Record<string, Box | null>>( boxesScript );
		assert.match( await profileAndCapture(), /^Saved/ );

		await page.goto( `${fixtureOrigin}/site-build.html?build=2` );
		await settle();
		const secondBoxes = await page.evaluate<Record<string, Box | null>>( boxesScript );
		assert.ok( secondBoxes["#promo"], "the second build adds the promo" );
		assert.match( await profileAndCapture(), /^Saved/ );

		const gallery = await page.context().newPage();
		await gallery.goto( `${extensionOrigin}/gallery/gallery.html#project/localhost` );
		const history = gallery.locator( "[aria-label=\"History\"]" );
		await history.waitFor();
		assert.equal( await history.locator( "tbody tr" ).count(), 2, "both snapshots are listed" );
		assert.match( await history.innerText(), /build-1[\s\S]*build-2|build-2[\s\S]*build-1/ );
		for ( const box of await history.locator( "input[type=checkbox]" ).all() ) {
			await box.check();
		}
		await history.getByRole( "button", { name: "Compare" } ).click();
		await gallery.waitForSelector( "[aria-label=\"Changed elements\"]" );

		const elements = await gallery.locator( "[aria-label=\"Changed elements\"]" ).innerText();
		assert.match( elements, /Added\s+div#promo/, "the added element is named" );
		assert.match(
			elements,
			/Restyled\s+[^\n]*title[^\n]*\s+color/i,
			"the restyled title names color"
		);
		assert.match( elements, /Moved\s+[^\n]*footer/i, "the pushed footer is listed as moved" );
		assert.ok( !/static/.test( elements ), "the unchanged block is not listed" );

		assert.match(
			await gallery.locator( "[aria-label=\"Changed CSS\"]" ).innerText(),
			/No rule changed/,
			"both builds share one style sheet"
		);

		const performance = gallery.locator( "[aria-label=\"Performance\"]" );
		const worse = await performance.locator( "td[data-tone=\"bad\"]" ).count();
		assert.ok( worse > 0, "the slower build shows a worse metric" );
		assert.match(
			await performance.innerText(),
			/slowWork/,
			"the slow function is compared"
		);

		await gallery
			.locator( "[aria-label=\"View\"] .segment", { hasText: "Difference" } )
			.click();
		const regions = await eventually(
			() =>
				gallery.evaluate<{ regions: Region[]; scale: number } | null>( `( () => {
					const canvas = document.querySelector( ".differenceImage" );
					if ( !canvas?.dataset.regions ) return null;
					return { regions: JSON.parse( canvas.dataset.regions ), scale: canvas.width / 1200 };
				} )()` ),
			( found ) => found !== null
		);
		if ( !regions ) throw new Error( "No difference was drawn" );
		const inCss = regions.regions.map( ( region ) => ( {
			left: region.left / regions.scale,
			top: region.top / regions.scale,
			width: region.width / regions.scale,
			height: region.height / regions.scale
		} ) );
		const changed = [
			secondBoxes["#promo"],
			firstBoxes[".footer"],
			secondBoxes[".footer"]
		]
			.filter( ( box ): box is Box => box !== null && box !== undefined );
		for ( const box of changed ) {
			assert.ok( covers( inCss, box ), `a region outlines ${JSON.stringify( box )}` );
		}
		const unchanged = secondBoxes[".static"];
		assert.ok(
			unchanged && !inCss.some( ( region ) => overlaps( region, unchanged ) ),
			"no region touches the unchanged block"
		);

		await page.context().setOffline( true );
		for ( const build of [ "build-1", "build-2" ] ) {
			await gallery.goto( `${extensionOrigin}/gallery/gallery.html#project/localhost` );
			await gallery
				.locator( "[aria-label=\"History\"] tr", { hasText: build } )
				.getByRole( "button", { name: "Open" } )
				.click();
			const shown = await gallery.waitForSelector(
				".libraryView:not([hidden]) .snapshotFrame"
			);
			const frame = await shown.contentFrame();
			await frame?.waitForSelector( ".title" );
			const text = await frame?.evaluate<string>( "document.body.innerText" );
			assert.match( text ?? "", /Site history/, `${build} opens offline` );
			assert.equal( /New/.test( text ?? "" ), build === "build-2" );
		}
		await page.context().setOffline( false );
	},
	"site-build.html?build=1",
	180_000
);
