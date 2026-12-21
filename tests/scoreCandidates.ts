import assert from "node:assert/strict";
import type { Aim, Picked } from "../scripts/captureCandidates.ts";
import { aimCall, pickCall, releaseCoversCall } from "../scripts/captureCandidates.ts";
import { eventually, runTest } from "./harness.ts";

await runTest(
	"scoreCandidates",
	async ( { page, inPanel, openStyleTools } ) => {
		await openStyleTools();
		const run = <Result>( expression: string ) =>
			inPanel<Result>( `return await ( ${expression} );` );
		const pick = () => run<Picked>( pickCall( 10, 0 ) );
		const labelsOf = ( picked: Picked ) => picked.candidates.map( ( { label } ) => label );

		const early = await pick();
		assert.ok(
			!labelsOf( early ).some( ( label ) => label.includes( "Late button" ) ),
			"the button in the closed shadow root isn't there yet"
		);
		await page.evaluate( "window.addLateButton()" );
		const late = await eventually(
			pick,
			( picked ) => labelsOf( picked ).some( ( label ) => label.includes( "Late button" ) )
		);
		const labels = labelsOf( late );
		const aimAt = ( text: string ) => {
			const index = labels.findIndex( ( label ) => label.includes( text ) );
			assert.ok( index >= 0, `${text} is a candidate: ${labels.join( ", " )}` );
			return run<Aim>( aimCall( index, 0 ) );
		};

		const veiled = await aimAt( "Under a veil" );
		assert.ok(
			!( "skipped" in veiled ),
			`a cover that paints nothing is passed: ${JSON.stringify( veiled )}`
		);
		assert.equal( "usedCover" in veiled && veiled.usedCover, "div.veil" );
		assert.equal(
			await run<boolean>(
				"document.querySelector( '.veil' ).hasAttribute( 'data-capture-score-cover' )"
			),
			true
		);
		await run( releaseCoversCall() );
		assert.equal(
			await run<boolean>(
				"document.querySelector( '.veil' ).hasAttribute( 'data-capture-score-cover' )"
			),
			false,
			"the cover gets its pointer events back"
		);

		const badged = await aimAt( "Half covered" );
		assert.ok(
			!( "skipped" in badged ),
			`an uncovered point is found: ${JSON.stringify( badged )}`
		);
		assert.ok(
			"x" in badged && badged.x > badged.left + 120,
			"the aim lands beside the badge"
		);

		const blocked = await aimAt( "Covered" );
		assert.deepEqual( blocked, { skipped: "covered by div.blocker" } );

		const lateAim = await aimAt( "Late button" );
		assert.ok(
			!( "skipped" in lateAim ),
			`a button in a closed shadow root is reachable: ${JSON.stringify( lateAim )}`
		);
		assert.equal( "steps" in lateAim && lateAim.steps, 0 );
	},
	"score-candidates.html",
	90_000
);
