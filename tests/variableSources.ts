import assert from "node:assert/strict";
import { runTest } from "./harness.ts";

type BrandRow = { definedIn: string; value: string; uses: string };

await runTest(
	"variableSources",
	async ( { page, settle, openStyleTools } ) => {
		const styleTools = await openStyleTools();
		await styleTools.view( "Inspect" );

		const brandRowOf = async ( id: string ) => {
			const box = await page.locator( `#${id}` ).boundingBox();
			if ( !box ) throw new Error( `No #${id}` );
			await page.mouse.click( box.x + box.width / 2, box.y + box.height / 2 );
			await settle();
			return styleTools<BrandRow>( `
				const row = () => [ ...document.querySelectorAll( "[aria-label='Variables'] .tokenRow" ) ]
					.find( ( candidate ) => candidate.querySelector( ".tokenPath" )?.textContent === "--brand" );
				await waitFor( () =>
					document.querySelector( ".selectionHeader .selector" )?.textContent.includes( ${
				JSON.stringify( id )
			} )
					&& row()?.querySelector( ".countButton" )
				, 5000 );
				return {
					definedIn: row().querySelector( ".tokenSource" )?.textContent ?? "",
					value: row().querySelector( ".valueInput" ).value,
					uses: row().querySelector( ".countButton" ).textContent.trim()
				};
			` );
		};
		const computedBrandOf = ( id: string ) =>
			page.evaluate<string>(
				`getComputedStyle( document.getElementById( ${
					JSON.stringify( id )
				} ) ).getPropertyValue( "--brand" ).trim()`
			);

		const expected = [
			[ "plain", ":root in <style>" ],
			[ "dark", ".dark in <style>" ],
			[ "card", ".card in <style> @media (min-width: 1px)" ],
			[ "inline", "style attribute" ]
		] as const;
		for ( const [ id, definedIn ] of expected ) {
			const row = await brandRowOf( id );
			assert.equal(
				row.definedIn,
				definedIn,
				`--brand on #${id} is defined by the rule that wins`
			);
			assert.equal(
				row.value,
				await computedBrandOf( id ),
				`and its value is the computed one`
			);
			assert.equal( row.uses, "4 uses", "every element whose rule reads --brand counts" );
		}
	},
	"variable-sources.html"
);
