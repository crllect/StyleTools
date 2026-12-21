import { Glob } from "bun";
import { join } from "node:path";

const testDirectory = "tests";
const helperFiles = [ "harness.ts", "imageDifference.ts", "pageCaptureSteps.ts", "frameRects.ts" ];

const nameOf = ( file: string ) => file.replace( /\.ts$/, "" );

const allTests = [ ...new Glob( "*.ts" ).scanSync( testDirectory ) ]
	.filter( ( file ) => !helperFiles.includes( file ) )
	.sort();

const requested = process.argv.slice( 2 ).map( nameOf );
const unknown = requested.filter( ( name ) =>
	!allTests.some( ( file ) => nameOf( file ) === name )
);
if ( unknown.length > 0 ) {
	console.error( `No test named ${unknown.join( ", " )}` );
	process.exit( 1 );
}

const selected = requested.length > 0
	? allTests.filter( ( file ) => requested.includes( nameOf( file ) ) )
	: allTests;

const secondsSince = ( started: number ) => Math.round( ( performance.now() - started ) / 1000 );

const runFile = async ( file: string ) => {
	const started = performance.now();
	const child = Bun.spawn( [ "bun", join( testDirectory, file ) ], {
		stdout: "inherit",
		stderr: "inherit"
	} );
	const passed = await child.exited === 0;
	return { name: nameOf( file ), passed, seconds: secondsSince( started ) };
};

const started = performance.now();
const results = [];
for ( const file of selected ) results.push( await runFile( file ) );

const failed = results.filter( ( result ) => !result.passed );
const slowest = [ ...results ].sort( ( a, b ) => b.seconds - a.seconds ).slice( 0, 3 );

console.log( "" );
console.log(
	`${results.length - failed.length} of ${results.length} passed in ${secondsSince( started )}s`
);
console.log(
	`Slowest: ${slowest.map( ( result ) => `${result.name} ${result.seconds}s` ).join( ", " )}`
);
if ( failed.length > 0 ) {
	console.log( `Failed: ${failed.map( ( result ) => result.name ).join( ", " )}` );
	console.log(
		`Rerun: bun run test:browser ${failed.map( ( result ) => result.name ).join( " " )}`
	);
	process.exit( 1 );
}
