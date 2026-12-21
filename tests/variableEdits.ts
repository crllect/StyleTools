import assert from "node:assert/strict";
import { runTest } from "./harness.ts";

type Where = "plain" | "open" | "closed";

const black = "rgb(0, 0, 0)";
const green = "rgb(0, 170, 0)";
const places: Where[] = [ "plain", "open", "closed" ];

await runTest(
	"variableEdits",
	async ( { page, settle, openStyleTools } ) => {
		const styleTools = await openStyleTools();
		const click = async ( selector: string, label: string ) => {
			await styleTools(
				`( await waitFor( () => byText( ${JSON.stringify( selector )}, ${
					JSON.stringify( label )
				} ) ) ).click();`
			);
			await settle();
		};
		const colorsIn = ( where: Where ) =>
			page.evaluate<Record<string, string>>(
				`window.colorsIn( ${JSON.stringify( where )} )`
			);
		const expectOnlyCharlieGreen = async ( where: Where, message: string ) => {
			const colors = await colorsIn( where );
			assert.deepEqual(
				colors,
				{ Alpha: black, Bravo: black, Charlie: green, Delta: black, Echo: black },
				`${message} (${where})`
			);
		};
		const selectorText = () =>
			styleTools<string>(
				`return document.querySelector( ".selectionHeader .selector" )?.textContent ?? "";`
			);
		const selectCharlie = async ( where: Where ) => {
			const before = await selectorText();
			const point = await page.evaluate<{ x: number; y: number }>(
				`window.boxOf( ${JSON.stringify( where )}, "Charlie" )`
			);
			await page.mouse.click( point.x, point.y );
			await settle();
			await styleTools( `
				await waitFor( () => {
					const text = document.querySelector( ".selectionHeader .selector" )?.textContent ?? "";
					return text !== ${JSON.stringify( before )} && text.includes( "li" );
				}, 5000 );
			` );
		};
		const editX = async ( value: string ) => {
			await styleTools( `
				const input = await waitFor( () => document.querySelector( 'input[aria-label="--x"]' ), 5000 );
				input.value = ${JSON.stringify( value )};
				input.dispatchEvent( new Event( "change", { bubbles: true } ) );
			` );
			await settle();
		};
		const rerenderTimes = async ( times: number, where: Where ) => {
			for ( let render = 1; render <= times; render++ ) {
				await page.evaluate( "window.rerender()" );
				await settle();
				await expectOnlyCharlieGreen(
					where,
					`the edit follows Charlie after re-render ${render}`
				);
			}
		};

		const activeView = () =>
			styleTools<string>(
				`return document.querySelector( ".viewTab[aria-selected='true']" )?.textContent ?? "";`
			);

		await styleTools.view( "Inspect" );
		for ( const where of places ) {
			await selectCharlie( where );
			await page.mouse.move( 1100, 700 );
			await settle();
			await page.evaluate( "window.rerender()" );
			await settle();
			await editX( "#00aa00" );
			await expectOnlyCharlieGreen( where, "the edit applies to the selected element" );
			await rerenderTimes( 5, where );
		}

		await styleTools.view( "Home" );
		await page.evaluate( "window.rerender()" );
		await page.waitForTimeout( 600 );
		assert.equal(
			await activeView(),
			"Home",
			"following the selection through a re-render does not switch views"
		);
		await click( "label", "Keep on reload" );
		await page.waitForTimeout( 1300 );
		await page.reload();
		await page.waitForTimeout( 1800 );
		for ( const where of places ) {
			await expectOnlyCharlieGreen( where, "the edit comes back after a reload" );
		}
		await page.evaluate( "window.rerender()" );
		await settle();
		for ( const where of places ) {
			await expectOnlyCharlieGreen( where, "and keeps following after a reload" );
		}

		await styleTools.view( "Home" );
		await click( "label", "Keep on reload" );
		await click( "[aria-label='This page'] button", "Reset" );
		await page.waitForTimeout( 500 );
		for ( const where of places ) {
			assert.equal(
				( await colorsIn( where ) ).Charlie,
				black,
				`Reset removes the edit (${where})`
			);
		}
		assert.equal( await page.evaluate<number>( "window.editMarks()" ), 0, "no mark is left" );
		assert.equal(
			await page.evaluate<number>( "window.ownSheetsLeft()" ),
			0,
			"no sheet is left"
		);
	},
	"rerender.html"
);
