import assert from "node:assert/strict";
import { runTest } from "./harness.ts";

await runTest(
	"animationNames",
	async ( { openStyleTools } ) => {
		const styleTools = await openStyleTools();
		await styleTools.view( "Motion" );
		const names = await styleTools<string[]>( `
			await waitFor( () => document.querySelectorAll( ".timelineName" ).length >= 4 );
			return [ ...document.querySelectorAll( ".timelineName" ) ].map( ( row ) => row.firstElementChild.textContent );
		` );
		assert.deepEqual(
			[ ...names ].sort(),
			[ "Fade", "Slide", "float", "spin" ],
			"module and hashed names become readable, plain names stay"
		);
	},
	"animation-names.html"
);
