import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { launchDevelopmentBrowser } from "./dev/browserSession.ts";

const root = resolve( dirname( fileURLToPath( import.meta.url ) ), ".." );
const buildScript = join( root, "scripts/build.ts" );
const extensionDirectory = join( root, "dist" );
const defaultStartAddress = "https://example.com";
const startProtocols = [ "http:", "https:", "file:" ];

const headless = process.argv.includes( "--headless" );
const requestedAddresses = process.argv.slice( 2 ).filter( ( argument ) =>
	!argument.startsWith( "--" )
);
const startAddresses = requestedAddresses.length > 0 ? requestedAddresses : [ defaultStartAddress ];
for ( const address of startAddresses ) {
	if ( !startProtocols.includes( new URL( address ).protocol ) ) {
		throw new Error( "Startup URLs must use HTTP, HTTPS, or file schemes" );
	}
}

const runBuildScript = ( ...flags: string[] ) =>
	Bun.spawn( [ process.execPath, buildScript, ...flags ], {
		cwd: root,
		stdout: "inherit",
		stderr: "inherit"
	} );

if ( await runBuildScript().exited !== 0 ) throw new Error( "Initial build failed" );

const stopped = Promise.withResolvers<void>();
process.once( "SIGINT", () => stopped.resolve() );
process.once( "SIGTERM", () => stopped.resolve() );

const buildWatcher = runBuildScript( "--watch" );
void buildWatcher.exited.then( () => stopped.resolve() );

let browser: Awaited<ReturnType<typeof launchDevelopmentBrowser>> | undefined;
let terminal: ReturnType<typeof createInterface> | undefined;
try {
	browser = await launchDevelopmentBrowser( extensionDirectory, headless );
	const { context } = browser;
	context.on( "close", () => stopped.resolve() );

	const connection = context.browser();
	if ( !connection ) throw new Error( "Browser connection is unavailable" );
	const inspector = await connection.newBrowserCDPSession();

	const [ firstAddress, ...otherAddresses ] = startAddresses;
	const firstPage = context.pages()[0] ?? await context.newPage();
	const openAddress = async ( page: typeof firstPage, address: string ) => {
		await page.goto( address, { waitUntil: "domcontentloaded" } ).catch( ( error: unknown ) =>
			console.error( `Navigation: ${String( error ).split( "\n" )[0]}` )
		);
	};
	if ( firstAddress ) await openAddress( firstPage, firstAddress );
	for ( const address of otherAddresses ) await openAddress( await context.newPage(), address );

	let reloading = false;
	const reloadExtension = async () => {
		if ( reloading ) return;
		reloading = true;
		try {
			await inspector.send( "Extensions.loadUnpacked", { path: extensionDirectory } );
			for ( const page of context.pages() ) {
				if ( /^https?:/.test( page.url() ) ) {
					await page.reload( { waitUntil: "domcontentloaded" } );
				}
			}
			console.log( "Extension reloaded" );
		} finally {
			reloading = false;
		}
	};

	terminal = createInterface( { input: process.stdin } );
	terminal.on( "line", ( command ) => {
		switch ( command.trim() ) {
			case "r":
				void reloadExtension().catch( ( error: unknown ) =>
					console.error( `Reload: ${String( error )}` )
				);
				break;
			case "q":
				stopped.resolve();
				break;
		}
	} );
	console.log( "StyleTools dev browser is running. Type r to reload the extension, q to quit." );

	await stopped.promise;
} finally {
	terminal?.close();
	try {
		await browser?.close();
	} finally {
		buildWatcher.kill( "SIGTERM" );
		await buildWatcher.exited;
	}
}
