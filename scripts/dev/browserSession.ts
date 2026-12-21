import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";

const closeTimeoutMs = 5000;

export type BrowserOptions = { extraArgs?: string[]; showsScrollbars?: boolean };

export const launchDevelopmentBrowser = async (
	extension: string,
	headless: boolean,
	{ extraArgs = [], showsScrollbars = false }: BrowserOptions = {}
) => {
	const profile = await mkdtemp( join( tmpdir(), "styletools-dev-" ) );
	try {
		const context = await chromium.launchPersistentContext( profile, {
			channel: "chromium",
			headless,
			viewport: null,
			colorScheme: null,
			ignoreDefaultArgs: showsScrollbars ? [ "--hide-scrollbars" ] : [],
			args: [
				`--disable-extensions-except=${extension}`,
				`--load-extension=${extension}`,
				"--enable-unsafe-extension-debugging",
				...extraArgs
			]
		} );
		return {
			context,
			close: async () => {
				try {
					await Promise.race( [
						context.close(),
						new Promise( ( resolve ) => setTimeout( resolve, closeTimeoutMs ) )
					] );
					await context.browser()?.close().catch( () => {} );
				} finally {
					await rm( profile, { recursive: true, force: true } );
				}
			}
		};
	} catch ( error ) {
		await rm( profile, { recursive: true, force: true } );
		throw error;
	}
};
