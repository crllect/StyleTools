import assert from "node:assert/strict";
import { runTest, scrubRowScript } from "./harness.ts";

type BarMeasure = { left: number; width: number; playhead: number };

const windowMs = 14_000;
const tolerance = 0.01;

const measureBar = ( name: string ) => `
	const track = await waitFor( () => document.querySelector( '[role="slider"][aria-label="Scrub ${name}"]' ) );
	const lane = track.querySelector( ".timelineLane" ).getBoundingClientRect();
	const bar = track.querySelector( ".timelineBar" ).getBoundingClientRect();
	const playhead = track.querySelector( ".timelinePlayhead" ).getBoundingClientRect();
	return {
		left: ( bar.left - lane.left ) / lane.width,
		width: bar.width / lane.width,
		playhead: ( playhead.left + playhead.width / 2 - bar.left ) / bar.width
	};
`;

const animationTime = ( name: string ) =>
	`document.getAnimations().find( ( animation ) => animation.animationName === "${name}" ).currentTime`;

const assertNear = ( actual: number, expected: number, message: string ) =>
	assert.ok(
		Math.abs( actual - expected ) <= tolerance,
		`${message} (${actual.toFixed( 4 )}, expected ${expected.toFixed( 4 )})`
	);

await runTest( "timelineScale", async ( { page, settle, openStyleTools } ) => {
	const styleTools = await openStyleTools();
	await styleTools.view( "Motion" );
	await styleTools(
		`await waitFor( () => document.querySelectorAll( ".timelineRow" ).length >= 3, 5000 );`
	);
	await settle();

	const short = await styleTools<BarMeasure>( measureBar( "fade" ) );
	assertNear( short.left, 0, "the 2 s row starts at 0" );
	assertNear( short.width, 1, "and fills its own track" );

	const long = await styleTools<BarMeasure>( measureBar( "drift" ) );
	assertNear( long.left, 0, "the 14 s row starts at 0" );
	assertNear( long.width, 1, "and fills the whole track" );

	const loop = await styleTools<BarMeasure>( measureBar( "pulse" ) );
	assertNear( loop.width, 1, "an infinite loop shows one 0.5 s iteration across its track" );

	await styleTools( scrubRowScript( "drift", 0.5 ) );
	await settle();
	const halfway = await page.evaluate<number>( animationTime( "drift" ) );
	assert.ok( Math.abs( halfway - 7000 ) <= 30, `scrubbing to half lands at 7 s (${halfway})` );
	assertNear(
		( await styleTools<BarMeasure>( measureBar( "drift" ) ) ).playhead,
		0.5,
		"the playhead sits halfway along the bar"
	);

	await styleTools( `
		const track = await waitFor( () => document.querySelector( '[role="slider"][aria-label="Scrub drift"]' ) );
		track.dispatchEvent( new KeyboardEvent( "keydown", { key: "End", bubbles: true } ) );
	` );
	await settle();
	const end = await page.evaluate<number>( animationTime( "drift" ) );
	assert.ok(
		end >= 13_900 && end <= windowMs,
		`scrubbing the 14 s row reaches its end (${end})`
	);
	assertNear(
		( await styleTools<BarMeasure>( measureBar( "drift" ) ) ).playhead,
		1,
		"with the playhead at the end of the bar"
	);

	await styleTools(
		`( await waitFor( () => [ ...document.querySelectorAll( ".timelineName" ) ].find( ( name ) => name.firstElementChild?.textContent === "pulse" ) ) ).click();`
	);
	await settle();
	assert.equal(
		await styleTools<number>(
			`return document.querySelectorAll( ".timelineRow[data-selected='true']" ).length;`
		),
		1,
		"the clicked row is the one selected row"
	);

	assert.ok(
		await styleTools<boolean>(
			`const body = document.querySelector( ".appBody" ); return body.scrollWidth <= body.clientWidth;`
		),
		"nothing scrolls sideways"
	);
}, "timeline-scale.html" );
