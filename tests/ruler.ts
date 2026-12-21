import assert from "node:assert/strict";
import { eventually, runTest } from "./harness.ts";

await runTest(
	"ruler",
	async ( { page, drag, inPanel, settle, openStyleTools } ) => {
		const styleTools = await openStyleTools();
		const readout = async () => {
			await page.waitForTimeout( 350 );
			return styleTools<string>( `
				const windows = document.querySelectorAll( "[data-measurement]" );
				const selected = document.querySelector( "[data-measurement][aria-current='true']" );
				const count = windows.length + ( windows.length === 1 ? " measurement " : " measurements " );
				return ( count + ( selected?.innerText ?? "" ) ).replace( /\\s+/g, " " );
			` );
		};
		const clickInStyleTools = ( selector: string, text: string ) =>
			styleTools(
				`( await waitFor( () => byText( ${JSON.stringify( selector )}, ${
					JSON.stringify( text )
				} ) ) ).click();`
			);
		const pageClicks = () => page.evaluate<number>( "window.clicks ?? 0" );
		const isShielded = () =>
			inPanel<boolean>( `return !panel.querySelector( ".shield" ).hidden;` );
		const shieldCursor = () =>
			inPanel<string>( `return panel.querySelector( ".shield" ).style.cursor;` );
		const overlayPixel = ( x: number, y: number ) =>
			inPanel<number[]>( `
			const canvas = panel.querySelector( "canvas.overlay" );
			const scale = canvas.width / canvas.clientWidth;
			return [ ...canvas.getContext( "2d" ).getImageData( ${x} * scale, ${y} * scale, 1, 1 ).data ];
		` );
		const isSnapColor = ( [ red = 0, green = 0, blue = 0 ]: number[] ) =>
			red > 200 && green < 120 && blue > 60 && blue < 180;
		const chooseShape = ( shape: string ) => clickInStyleTools( "button", shape );
		const press = async ( key: string ) => {
			await page.keyboard.press( key );
			await settle();
		};

		await styleTools.view( "Measure" );
		await press( "m" );
		await clickInStyleTools( "label", "Snap" );
		assert.equal( await isShielded(), true );

		await drag( [ 700, 500 ], [ 900, 550 ] );
		assert.match(
			await readout(),
			/1 measurement .*1 700px 500px 2 900px 550px Center 800px 525px Width 200px Height 50px/
		);

		await page.keyboard.down( "Shift" );
		await drag( [ 700, 600 ], [ 850, 620 ] );
		await page.keyboard.up( "Shift" );
		assert.match( await readout(), /2 measurements .*Width 150px .*Height 150px/ );

		await page.mouse.click( 200, 400 );
		await settle();
		assert.match( await readout(), /3 measurements .*Width 230px Height 150px/ );
		await styleTools.view( "Home" );
		await clickInStyleTools( "[aria-label='Default unit'] button", "em" );
		await styleTools.view( "Measure" );
		assert.match(
			await readout(),
			/Width 11\.5em Height 7\.5em/,
			"the Home default unit converts sizes with the measured element's font size"
		);
		await styleTools.view( "Home" );
		await clickInStyleTools( "[aria-label='Default unit'] button", "px" );
		await styleTools.view( "Measure" );

		await press( "ArrowRight" );
		await press( "Shift+ArrowDown" );
		assert.match(
			await readout(),
			/Width 230px .*Height 150px/,
			"arrows move a measurement without resizing it"
		);
		await press( "Alt+ArrowRight" );
		await press( "Alt+Shift+ArrowDown" );
		assert.match( await readout(), /Width 231px .*Height 160px/, "Alt+arrows resize it" );
		await press( "Delete" );
		assert.match( await readout(), /2 measurements .*Width 150px/ );

		await page.mouse.move( 900, 550 );
		await settle();
		assert.equal( await shieldCursor(), "nwse-resize", "corner handle shows a resize cursor" );
		await drag( [ 900, 550 ], [ 950, 560 ] );
		assert.match(
			await readout(),
			/2 measurements .*Width 250px .*Height 60px/,
			"dragging a handle resizes"
		);

		await page.mouse.move( 800, 520 );
		await settle();
		assert.equal( await shieldCursor(), "move" );
		await drag( [ 800, 520 ], [ 800, 470 ] );
		assert.match(
			await readout(),
			/2 measurements .*Width 250px .*Height 60px/,
			"dragging the body moves"
		);
		await page.mouse.move( 800, 545 );
		await settle();
		assert.equal( await shieldCursor(), "crosshair", "the old spot is empty after the move" );
		await page.mouse.move( 800, 480 );
		await settle();
		assert.equal( await shieldCursor(), "move", "the new spot is occupied" );

		await page.mouse.click( 760, 700 );
		await settle();
		assert.match(
			await readout(),
			/2 measurements .*Width 150px .*Height 150px/,
			"clicking a measurement selects it"
		);

		await chooseShape( "line" );
		await drag( [ 300, 600 ], [ 600, 1000 ] );
		assert.match(
			await readout(),
			/Length 500px .*Horizontal 300px .*Vertical 400px .*Angle 306\.9°/
		);
		await page.keyboard.down( "Shift" );
		await drag( [ 300, 650 ], [ 500, 660 ] );
		await page.keyboard.up( "Shift" );
		assert.match( await readout(), /Length 200px .*Vertical 0px .*Angle 0°/ );

		await chooseShape( "circle" );
		await drag( [ 1000, 650 ], [ 1030, 690 ] );
		assert.match(
			await readout(),
			/Radius 20px Diameter 40px/,
			"a circle is drawn from the corner of the drag"
		);
		await page.keyboard.down( "Alt" );
		await drag( [ 1000, 650 ], [ 1030, 690 ] );
		await page.keyboard.up( "Alt" );
		assert.match(
			await readout(),
			/Radius 50px Diameter 100px/,
			"and from its center with Alt"
		);
		await page.mouse.click( 60, 85 );
		await settle();
		assert.match( await readout(), /Radius 6px .*Diameter 12px/ );

		await chooseShape( "rectangle" );
		await clickInStyleTools( "label", "Snap" );
		await page.mouse.move( 118, 317 );
		await settle();
		assert.ok(
			isSnapColor( await overlayPixel( 120, 200 ) ),
			"vertical guide is drawn along the box's left edge"
		);
		assert.ok(
			isSnapColor( await overlayPixel( 40, 320 ) ),
			"horizontal guide is drawn along the box's top edge"
		);
		await page.screenshot( { path: "artifacts/ruler.png" } );
		await drag( [ 118, 317 ], [ 353, 473 ] );
		assert.match( await readout(), /Width 230px .*Height 150px/ );

		await clickInStyleTools( "button", "Clear all" );
		assert.match( await readout(), /^0 measurements $/ );

		await page.mouse.click( 530, 310 );
		assert.equal( await pageClicks(), 0 );

		const railState = ( label: string ) =>
			styleTools<string | null>(
				`return document.querySelector( "[aria-label='Tools'] button[aria-label='${label}']" )?.getAttribute( "aria-pressed" ) ?? null;`
			);
		const pressed = ( label: string, expected: string ) =>
			eventually( () => railState( label ), ( state ) => state === expected );
		assert.equal(
			await pressed( "Select", "false" ),
			"false",
			"Select and Measure take turns"
		);
		await styleTools(
			`document.querySelector( "[aria-label='Tools'] button[aria-label='Measure']" ).click();`
		);
		assert.equal( await pressed( "Measure", "false" ), "false", "the rail turns Measure off" );
		assert.equal( await isShielded(), false, "with no tool on, the page gets the mouse" );

		await page.evaluate( "document.documentElement.style.fontSize = '20px'" );
		await styleTools.view( "Measure" );
		const converterField = ( label: string ) =>
			`document.querySelector( "[aria-label='Convert'] input[aria-label='${label}']" )`;
		const typeInto = ( label: string, value: string ) =>
			styleTools( `
				const input = await waitFor( () => ${converterField( label )} );
				input.focus();
				input.value = ${JSON.stringify( value )};
				input.dispatchEvent( new Event( "input", { bubbles: true } ) );
			` );
		const fieldValue = ( label: string ) =>
			styleTools<string>( `return ${converterField( label )}?.value ?? "";` );
		await eventually(
			() => styleTools<string>( `return document.body.innerText;` ),
			( text ) => text.includes( "root 20px" )
		);
		await typeInto( "Pixels", "30" );
		assert.equal( await fieldValue( "Rem" ), "1.5", "30px is 1.5rem at a 20px root" );
		await typeInto( "Rem", "2" );
		assert.equal( await fieldValue( "Pixels" ), "40", "and 2rem is 40px" );
		await page.evaluate( "document.documentElement.style.fontSize = '10px'" );
		assert.equal(
			await eventually( () => fieldValue( "Pixels" ), ( value ) => value === "20" ),
			"20",
			"a new root size updates the derived side"
		);
		assert.equal( await fieldValue( "Rem" ), "2", "while the typed side stays" );
		await page.waitForTimeout( 900 );
		assert.equal(
			await styleTools<boolean>(
				`return document.activeElement === ${converterField( "Rem" )};`
			),
			true,
			"polling keeps the focus in the field"
		);
		const converterLayout = await styleTools<{ insets: number[]; heights: number[] }>( `
			const section = document.querySelector( "[aria-label='Convert']" );
			const outer = section.getBoundingClientRect();
			const control = section.querySelector( ".control" ).getBoundingClientRect();
			return {
				insets: [
					Math.round( outer.right - control.right ),
					Math.round( outer.bottom - control.bottom ),
					Math.round( control.left - outer.left )
				],
				heights: [ ...section.querySelectorAll( "input" ) ].map( ( input ) =>
					Math.round( input.getBoundingClientRect().height )
				)
			};
		` );
		assert.deepEqual(
			converterLayout,
			{ insets: [ 12, 12, 12 ], heights: [ 26, 26 ] },
			"the converter window has the standard insets and control height"
		);
		await page.evaluate( "document.documentElement.style.fontSize = ''" );
	}
);
