import assert from "node:assert/strict";
import { openTestSession } from "./harness.ts";
import type { ImageDifference } from "./imageDifference.ts";
import { imageDifference } from "./imageDifference.ts";

type StateName = "default" | "hover" | "focus" | "pressed" | "disabled";

const session = await openTestSession( "capture.html" );
const timeout = setTimeout( () => {
	console.error( "timeout capture" );
	void session.close().finally( () => process.exit( 1 ) );
}, 150_000 );

const transitionMs = 400;

try {
	const { page, extensionOrigin, openPanel, openStyleTools, settle } = session;
	const primary = page.locator( "#primary" );
	const live = new Map<StateName, Buffer>();
	const away = () => page.mouse.move( 900, 600 );
	const shoot = async ( state: StateName ) => {
		await page.waitForTimeout( transitionMs );
		live.set( state, await primary.screenshot( { path: `artifacts/live-${state}.png` } ) );
	};

	await away();
	await shoot( "default" );
	await primary.hover();
	await shoot( "hover" );
	await page.mouse.down();
	await shoot( "pressed" );
	await page.mouse.up();
	await page.evaluate( "document.activeElement.blur()" );
	await away();
	await page.evaluate( "document.getElementById( 'primary' ).nextElementSibling.focus()" );
	await page.keyboard.press( "Shift+Tab" );
	await shoot( "focus" );
	await page.evaluate( "document.activeElement.blur()" );
	await page.evaluate( "document.getElementById( 'primary' ).disabled = true" );
	await shoot( "disabled" );
	await page.evaluate( "document.getElementById( 'primary' ).disabled = false" );
	await page.waitForTimeout( transitionMs );

	await openPanel();
	await page.keyboard.press( "c" );
	const label = await page.locator( "#label" ).boundingBox();
	if ( !label ) throw new Error( "No label" );
	await page.mouse.move( label.x + 4, label.y + label.height / 2 );
	await settle();
	await page.mouse.click( label.x + 4, label.y + label.height / 2 );
	await page.waitForTimeout( 1500 );

	assert.equal(
		await page.evaluate<string>(
			"[ ...document.querySelectorAll( '[data-st-force], [data-st-forcing]' ) ].length + ' ' + document.getElementById( 'primary' ).disabled"
		),
		"0 false",
		"capturing leaves no trace on the live page"
	);
	await away();
	await page.waitForTimeout( transitionMs );
	await page.evaluate( "document.querySelector( 'style-tools' )?.remove()" );
	const afterCapture = await primary.screenshot();

	const inStyleTools = await openStyleTools();
	const panel = await inStyleTools<{
		heading: string;
		previews: Record<string, string>;
		variants: string[];
		code: Record<string, string>;
	}>( `
		await waitFor( () => document.querySelectorAll( ".stateTile iframe" ).length > 0 );
		const previews = Object.fromEntries(
			[ ...document.querySelectorAll( '[aria-label="States"] iframe' ) ].map( ( frame ) => [
				frame.dataset.state,
				frame.getAttribute( "srcdoc" )
			] )
		);
		const toggle = ( label, on ) => {
			const button = [ ...document.querySelectorAll( '[aria-label="Code"] .groupHeader button' ) ]
				.find( ( candidate ) => candidate.textContent.trim() === label );
			if ( ( button.getAttribute( "aria-pressed" ) === "true" ) !== on ) button.click();
		};
		const read = ( title ) =>
			document.querySelector( \`[aria-label="Code"] pre[aria-label="\${title} code"]\` )?.textContent ?? "";
		const code = {};
		for ( const [ react, tailwind, key ] of [
			[ false, false, "HTML" ],
			[ true, false, "React" ],
			[ false, true, "Tailwind" ],
			[ true, true, "TailwindReact" ]
		] ) {
			toggle( "React", react );
			toggle( "Tailwind", tailwind );
			await new Promise( ( resolve ) => setTimeout( resolve, 30 ) );
			code[ key ] = read( react ? "JSX" : "HTML" );
			if ( !react && !tailwind ) code.CSS = read( "CSS" );
		}
		return {
			heading: document.querySelector( ".components" ).dataset.name,
			previews,
			variants: [ ...document.querySelectorAll( '[aria-label="Variants"] figcaption' ) ].map(
				( caption ) => caption.textContent.replace( /\\s+/g, " " ).trim()
			),
			code
		};
	` );

	assert.equal( panel.heading, "Get started", "the span promotes to its button" );
	assert.deepEqual(
		Object.keys( panel.previews ).sort(),
		[ "default", "disabled", "focus", "hover", "pressed" ],
		"every state with styles is captured"
	);

	await inStyleTools( `
		[ ...document.querySelectorAll( "button" ) ].find( ( button ) => button.textContent.includes( "Save to Library" ) ).click();
		await waitFor( () => document.querySelector( '[role="status"]' ) );
		return true;
	` );

	const scratch = await page.context().newPage();
	await scratch.setViewportSize( { width: 1200, height: 800 } );
	const differences: Record<string, ImageDifference> = {};
	for ( const [ state, document ] of Object.entries( panel.previews ) ) {
		const preview = await page.context().newPage();
		await preview.setViewportSize( { width: 1200, height: 800 } );
		await preview.setContent( document );
		const captured = await preview.locator( ".btn" ).first().screenshot( {
			path: `artifacts/captured-${state}.png`
		} );
		await preview.close();
		const original = live.get( state as StateName );
		if ( !original ) throw new Error( `No live ${state}` );
		differences[state] = await imageDifference( scratch, original, captured );
	}
	const baseline = live.get( "default" );
	if ( !baseline ) throw new Error( "No live default" );
	differences.afterCapture = await imageDifference( scratch, baseline, afterCapture );
	await scratch.close();
	console.log( "pixel differences", JSON.stringify( differences ) );
	assert.ok(
		Object.values( differences ).every( ( { sameSize, differing, largest, pixels } ) =>
			sameSize && ( differing === 0 || ( differing <= pixels * 0.01 && largest <= 24 ) )
		),
		`every captured state matches the live page pixel for pixel: ${
			JSON.stringify( differences )
		}`
	);

	const css = panel.code.CSS ?? "";
	const rootBlock = /\n\.btn \{\n([\s\S]*?)\n\n/.exec( `\n${css}` )?.[1] ?? "";
	assert.match(
		rootBlock,
		/^\t--color-brand: #3366ff;/m,
		"tokens are declared on the root class"
	);
	assert.match( rootBlock, /background-color: var\(--color-brand\);/ );
	assert.match( rootBlock, /border-radius: var\(--radius-md\);/ );
	assert.match(
		rootBlock,
		/padding: calc\(var\(--spacing\) \* 3\) calc\(var\(--spacing\) \* 5\);/
	);
	assert.match( rootBlock, /font-size: var\(--text-sm\);/ );
	assert.doesNotMatch(
		rootBlock,
		/^\t(position|left|top|margin|width|height):/m,
		"page layout is stripped"
	);
	assert.match( css, /\n\t&:hover \{\n\t\tbackground-color: var\(--color-brand-strong\);/ );
	assert.match( css, /\n\t&:hover \.btn__icon \{\n\t\ttransform: translate\(2px, 0\);/ );
	assert.match(
		rootBlock,
		/display: inline-flex;/,
		"the authored display survives the flex parent"
	);
	assert.doesNotMatch( rootBlock, /row-rule-color/, "noise is left out" );
	assert.ok(
		[ ...rootBlock.matchAll( /^\t(--[\w-]+):/gm ) ].every( ( [ , name ] ) =>
			css.includes( `var(${name})` )
		),
		"only variables the component uses are declared"
	);
	assert.match( css, /\n\t&:focus-visible \{/ );
	assert.match( css, /\n\t&:active \{/ );
	assert.match( css, /\n\t&:disabled \{[^}]*opacity: 0\.45;/ );
	assert.match( css, /\n\t&\.btn--secondary \{/ );
	assert.deepEqual(
		panel.variants,
		[ "secondary 2 on this page" ],
		"the secondary buttons are a variant"
	);
	assert.match(
		panel.code.HTML ?? "",
		/^<button class="btn" type="button">\s*<svg class="btn__icon"/
	);
	assert.match(
		panel.code.React ?? "",
		/export const GetStartedButton = \( props \) => \(\n\t<button className="btn" type="button" \{\.\.\.props\}>/
	);
	assert.match( panel.code.Tailwind ?? "", /bg-brand/ );
	assert.match( panel.code.Tailwind ?? "", /hover:bg-brand-strong/ );
	assert.match( panel.code.Tailwind ?? "", /rounded-md/ );
	assert.match( panel.code.Tailwind ?? "", /py-3 px-5/ );
	assert.match(
		panel.code.TailwindReact ?? "",
		/<button className="[^"]*bg-brand[^"]*"[^>]*\{\.\.\.props\}>/,
		"React and Tailwind together give JSX with utility classes"
	);
	assert.match( panel.code.CSS ?? "", /\.btn \{/, "HTML and CSS sit in one code window" );

	const studio = await page.context().newPage();
	await studio.goto( `${extensionOrigin}/gallery/gallery.html` );
	await studio.locator( ".libraryItem" ).first().locator( ".preview" ).click();
	await studio.locator( ".componentDetail" ).waitFor();
	assert.equal(
		await studio.locator( ".componentDetail [aria-label=\"States\"] iframe" ).count(),
		5,
		"the Library shows every state"
	);
	await studio.setViewportSize( { width: 1200, height: 900 } );
	await studio.waitForTimeout( 800 );
	await studio.screenshot( { path: "artifacts/studio-component.png", fullPage: true } );
	await studio.close();

	console.log( "pass capture" );
} finally {
	clearTimeout( timeout );
	await session.close();
}
