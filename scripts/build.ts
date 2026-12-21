import { watch } from "node:fs";
import { cp, mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { solidPlugin } from "./build/solidPlugin.ts";

const root = resolve( dirname( fileURLToPath( import.meta.url ) ), ".." );
const sourceDirectory = join( root, "src" );
const isTestBuild = process.argv.includes( "--test" );
const outputDirectory = isTestBuild ? join( root, ".cache/test-extension" ) : join( root, "dist" );
const entryFiles = [
	"background.ts",
	"bootstrap.ts",
	"frameAgent.ts",
	"content.ts",
	"mainWorld/timeScale.ts",
	"mainWorld/openShadowRoots.ts",
	"mainWorld/colorScheme.ts",
	"mainWorld/profilerHooks.ts",
	"gallery/gallery.tsx",
	"pages/popup.tsx",
	"pages/devtools/devtools.ts",
	"pages/devtools/panel.tsx",
	"pages/devtools/sidebar.tsx",
	"pages/report/report.ts",
	"pages/replay/replay.tsx",
	"pages/interactive.ts",
	"pages/offscreen.ts",
	"worker/engine.ts"
];
const minifiedEntryFiles = [
	"bootstrap.ts",
	"mainWorld/timeScale.ts",
	"mainWorld/colorScheme.ts",
	"mainWorld/profilerHooks.ts"
];
const staticFiles = [
	"gallery/gallery.html",
	"gallery/gallery.css",
	"pages/pageTheme.css",
	"pages/report/report.html",
	"pages/report/report.css",
	"pages/replay/replay.html",
	"pages/replay/replay.css",
	"pages/popup.html",
	"pages/devtools/devtools.html",
	"pages/devtools/panel.html",
	"pages/devtools/sidebar.html",
	"pages/interactive.html",
	"pages/offscreen.html",
	"icons/icon.svg",
	"icons/icon16.png",
	"icons/icon32.png",
	"icons/icon48.png",
	"icons/icon128.png"
];
const legalFiles = [ "LICENSE", "LICENSE-PERMISSIONS.md", "THIRD-PARTY-NOTICES.txt" ];
const manifestFile = "manifest.json";
const testHostPermissions = [ "<all_urls>" ];
const testPermissions = [ "cookies", "browsingData", "userScripts" ];
const assemblyModules = [
	{ entry: "assembly/color.ts", output: "color.wasm" },
	{ entry: "assembly/pixels.ts", output: "pixels.wasm" }
];
const assemblyCompiler = join( root, "node_modules/assemblyscript/bin/asc.js" );
const rebuildDelayMs = 50;

const compileAssembly = ( { entry, output }: { entry: string; output: string } ) => {
	const compiler = Bun.spawn( [
		process.execPath,
		assemblyCompiler,
		join( sourceDirectory, entry ),
		"--outFile",
		join( outputDirectory, output ),
		"--optimize",
		"--runtime",
		"stub",
		"--use",
		"abort="
	], { stdout: "inherit", stderr: "inherit" } );
	return compiler.exited.then( ( exitCode ) => {
		if ( exitCode !== 0 ) throw new Error( `AssemblyScript build failed for ${entry}` );
	} );
};

const writeManifest = async () => {
	const manifest = await Bun.file( join( sourceDirectory, manifestFile ) ).json();
	if ( isTestBuild ) {
		manifest.host_permissions = testHostPermissions;
		manifest.permissions = [ ...manifest.permissions, ...testPermissions ];
	}
	await writeFile(
		join( outputDirectory, manifestFile ),
		JSON.stringify( manifest, null, "\t" )
	);
};

const copyStaticFiles = () =>
	Promise.all( [
		...staticFiles.map( async ( file ) => {
			await mkdir( dirname( join( outputDirectory, file ) ), { recursive: true } );
			await cp( join( sourceDirectory, file ), join( outputDirectory, file ) );
		} ),
		...legalFiles.map( async ( file ) => {
			await mkdir( outputDirectory, { recursive: true } );
			await cp( join( root, file ), join( outputDirectory, file ) );
		} )
	] );

const bundle = async ( files: string[], minify: boolean ) => {
	const result = await Bun.build( {
		entrypoints: files.map( ( file ) => join( sourceDirectory, file ) ),
		root: sourceDirectory,
		outdir: outputDirectory,
		format: "iife",
		target: "browser",
		minify,
		plugins: [ solidPlugin ]
	} );
	if ( !result.success ) throw new AggregateError( result.logs, "Bundling failed" );
};

const sizeBudgets: Record<string, number> = { "bootstrap.js": 6 * 1024 };

const checkBudgets = async () => {
	for ( const [ file, limit ] of Object.entries( sizeBudgets ) ) {
		const size = Bun.file( join( outputDirectory, file ) ).size;
		if ( size > limit ) {
			throw new Error( `${file} is ${size} bytes, over its ${limit} byte budget` );
		}
	}
};

const buildExtension = async () => {
	await mkdir( outputDirectory, { recursive: true } );
	await Promise.all( [
		writeManifest(),
		copyStaticFiles(),
		bundle( entryFiles.filter( ( file ) => !minifiedEntryFiles.includes( file ) ), false ),
		bundle( minifiedEntryFiles, true )
	] );
	await Promise.all( assemblyModules.map( compileAssembly ) );
	await checkBudgets();
	console.log( `Built ${outputDirectory}` );
};

const rebuildOnSourceChange = () => {
	let pendingRebuild: ReturnType<typeof setTimeout> | undefined;
	watch( sourceDirectory, { recursive: true }, () => {
		clearTimeout( pendingRebuild );
		pendingRebuild = setTimeout(
			() => buildExtension().catch( ( buildError: unknown ) => console.error( buildError ) ),
			rebuildDelayMs
		);
	} );
};

await buildExtension();
if ( process.argv.includes( "--watch" ) ) rebuildOnSourceChange();
