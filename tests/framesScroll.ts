import assert from "node:assert/strict";
import type { PageRect } from "./frameRects.ts";
import { contentRectIn, edgeMidpoints, hasColorNear, isAccent, loadedFrameAt, placedIn, rectIn } from "./frameRects.ts";
import { eventually, runTest } from "./harness.ts";

const followMs = 500;
const rotation = Math.PI / 6;

await runTest(
	"framesScroll",
	async ( { page, settle, inPanel, openStyleTools } ) => {
		const styleTools = await openStyleTools();
		await styleTools.view( "Inspect" );

		const outer = await loadedFrameAt( page.mainFrame(), "#outer" );
		const nested = await loadedFrameAt( outer, "#nested" );
		const scaled = await loadedFrameAt( page.mainFrame(), "#scaled" );
		const selected = () =>
			styleTools<string>(
				`return document.querySelector( ".selectionHeader .selector" )?.textContent ?? "";`
			);
		const select = async ( x: number, y: number, pattern: RegExp ) => {
			await page.mouse.click( x, y );
			await settle();
			assert.match(
				await eventually( selected, ( text ) => pattern.test( text ) ),
				pattern,
				`clicking at ${x}, ${y} selects ${pattern}`
			);
			await page.mouse.move( 1150, 780 );
			await page.waitForTimeout( followMs );
		};
		const outerRect = () => contentRectIn( page.mainFrame(), "#outer" );
		const inOuter = async ( selector: string ) =>
			placedIn( await outerRect(), await rectIn( outer, selector ) );
		const inNested = async ( selector: string ) =>
			placedIn(
				placedIn( await outerRect(), await contentRectIn( outer, "#nested" ) ),
				await rectIn( nested, selector )
			);
		const accentNear = ( x: number, y: number ) => hasColorNear( inPanel, x, y, isAccent );
		const assertOutlined = async ( rect: PageRect, what: string ) => {
			const { left, right, top } = edgeMidpoints( rect );
			for ( const [ side, point ] of Object.entries( { left, right, top } ) ) {
				assert.ok(
					await eventually( () => accentNear( point.x, point.y ), Boolean ),
					`${what}: the outline's ${side} edge is at ${Math.round( point.x )}, ${
						Math.round( point.y )
					}`
				);
			}
		};

		const target = await inOuter( "#target" );
		await select( target.left + 20, target.top + 20, /#target/ );
		await assertOutlined( target, "a selection in a cross-origin frame" );

		await outer.evaluate( "window.scrollTo( 0, 40 )" );
		await page.waitForTimeout( followMs );
		await assertOutlined( await inOuter( "#target" ), "after the frame's window scrolls" );
		await outer.evaluate( "window.scrollTo( 0, 0 )" );
		await page.waitForTimeout( followMs );

		const innerTarget = await inOuter( "#inner-target" );
		await select( innerTarget.left + 20, innerTarget.top + 10, /#inner-target/ );
		await outer.evaluate( "document.getElementById( 'scroller' ).scrollTop = 20" );
		await page.waitForTimeout( followMs );
		await assertOutlined( await inOuter( "#inner-target" ), "after an inner scroller scrolls" );

		const deep = await inNested( "#deep" );
		await select( deep.left + 20, deep.top + 10, /#deep/ );
		await nested.evaluate( "window.scrollTo( 0, 15 )" );
		await page.waitForTimeout( followMs );
		await assertOutlined( await inNested( "#deep" ), "after the nested frame scrolls" );
		await outer.evaluate( "window.scrollTo( 0, 30 )" );
		await page.waitForTimeout( followMs );
		await assertOutlined( await inNested( "#deep" ), "after the middle frame scrolls" );
		await page.evaluate( "window.scrollTo( 0, 25 )" );
		await page.waitForTimeout( followMs );
		await assertOutlined( await inNested( "#deep" ), "after the top page scrolls" );
		await page.evaluate( "window.scrollTo( 0, 0 )" );
		await outer.evaluate( "window.scrollTo( 0, 0 )" );
		await page.waitForTimeout( followMs );

		const rotated = await inOuter( "#rotated" );
		const center = { x: rotated.left + rotated.width / 2, y: rotated.top + rotated.height / 2 };
		await select( center.x, center.y, /#rotated/ );
		const halfHeight = 15;
		const topMiddle = {
			x: center.x + halfHeight * Math.sin( rotation ),
			y: center.y - halfHeight * Math.cos( rotation )
		};
		assert.ok(
			await eventually( () => accentNear( topMiddle.x, topMiddle.y ), Boolean ),
			"a rotated element in a frame is outlined along its turned edge"
		);
		assert.ok(
			!await accentNear( rotated.left, rotated.top ),
			"a rotated element in a frame isn't drawn as its bounding box"
		);

		const scaledFrame = await contentRectIn( page.mainFrame(), "#scaled" );
		const scaledTarget = placedIn( scaledFrame, await rectIn( scaled, "#target" ), 0.5 );
		await select( scaledTarget.left + 10, scaledTarget.top + 10, /#target/ );
		await assertOutlined( scaledTarget, "a selection in a frame at scale( 0.5 )" );
	},
	"frames-scroll.html",
	120_000
);
