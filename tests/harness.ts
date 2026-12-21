import { join } from "node:path";
import { launchDevelopmentBrowser } from "../scripts/dev/browserSession.ts";

const root = join( import.meta.dir, ".." );
const fixtureDirectory = join( import.meta.dir, "fixtures" );
const hostTagName = "style-tools";
const viewportSize = { width: 1200, height: 800 };
const settleMs = 250;
const eventuallyPollMs = 50;
const testPreferences = { linkToolsAndViews: false };
const panelScriptTimeoutMs = 10_000;
const testTimeoutMs = 60_000;
const extensionName = "StyleTools";

type PanelRect = { x: number; y: number; width: number; height: number };

type TargetInfo = { targetId: string; type: string; url: string };

type CdpReply = {
	id: number;
	error?: unknown;
	result?: { result?: { value?: unknown }; exceptionDetails?: unknown; data?: string };
};

const targetAttempts = 50;
const targetPollMs = 100;
const fitAttempts = 10;
const waitForHelper = `
	const waitFor = async ( find, timeoutMs = 2500 ) => {
		const deadline = Date.now() + timeoutMs;
		while ( Date.now() < deadline ) {
			const found = await find();
			if ( found ) return found;
			await new Promise( ( resolve ) => setTimeout( resolve, 25 ) );
		}
		throw new Error( "Timed out waiting for " + find );
	};
`;
const pageHelpers = `
	const byText = ( selector, text ) =>
		[ ...document.querySelectorAll( selector ) ].find( ( element ) => element.textContent.trim() === text );
	${waitForHelper}
`;

const vendorFiles: Record<string, string> = {
	"/vendor/gsap.min.js": join( root, "node_modules/gsap/dist/gsap.min.js" )
};

const serveFixtures = () =>
	Bun.serve( {
		port: 0,
		fetch: async ( request ) => {
			const url = new URL( request.url );
			const contentSecurityPolicy = url.searchParams.get( "csp" );
			const fixture = Bun.file(
				vendorFiles[url.pathname] ?? join( fixtureDirectory, url.pathname )
			);
			if ( !await fixture.exists() ) return new Response( "Not found", { status: 404 } );
			const delayMs = Number( url.searchParams.get( "delay" ) ?? 0 );
			if ( delayMs > 0 ) await Bun.sleep( delayMs );
			return new Response( fixture, {
				headers: {
					...( contentSecurityPolicy
						? { "Content-Security-Policy": contentSecurityPolicy }
						: {} ),
					...( url.searchParams.has( "cors" )
						? { "Access-Control-Allow-Origin": "*" }
						: {} )
				}
			} );
		}
	} );

export const scrubRowScript = ( name: string, position: number ) => {
	const tenths = Math.floor( position * 10 + 1e-9 );
	const hundredths = Math.round( ( position - tenths / 10 ) * 100 );
	return `
		const track = await waitFor( () => document.querySelector( '[role="slider"][aria-label=${
		JSON.stringify( `Scrub ${name}` )
	}]' ) );
		const press = ( key, shiftKey = false ) =>
			track.dispatchEvent( new KeyboardEvent( "keydown", { key, shiftKey, bubbles: true } ) );
		press( "Home" );
		for ( let index = 0; index < ${tenths}; index++ ) press( "ArrowRight", true );
		for ( let index = 0; index < ${hundredths}; index++ ) press( "ArrowRight" );
	`;
};

export const eventually = async <Value>(
	read: () => Promise<Value>,
	isDone: ( value: Value ) => boolean,
	timeoutMs = 5000
) => {
	const deadline = Date.now() + timeoutMs;
	let value = await read();
	while ( !isDone( value ) && Date.now() < deadline ) {
		await Bun.sleep( eventuallyPollMs );
		value = await read();
	}
	return value;
};

export type SessionOptions = { browserArgs?: string[]; showsScrollbars?: boolean };

export const openTestSession = async (
	fixturePath = "page.html",
	{ browserArgs = [], showsScrollbars = false }: SessionOptions = {}
) => {
	const fixtureServer = serveFixtures();
	const fixtureOrigin = `http://localhost:${fixtureServer.port}`;
	const browser = await launchDevelopmentBrowser( join( root, ".cache/test-extension" ), true, {
		extraArgs: [ "--auto-open-devtools-for-tabs", ...browserArgs ],
		showsScrollbars
	} );
	const { context } = browser;
	const worker = context.serviceWorkers()[0] ?? await context.waitForEvent( "serviceworker" );
	const extensionId = new URL( worker.url() ).host;
	const extensionOrigin = `chrome-extension://${extensionId}`;
	const page = context.pages()[0] ?? await context.newPage();
	const connection = context.browser();
	if ( !connection ) throw new Error( "Browser connection is unavailable" );
	const browserSession = await connection.newBrowserCDPSession();
	const pageSession = await context.newCDPSession( page );
	const { frameTree } = await pageSession.send( "Page.getFrameTree" );
	const mainFrameId = frameTree.frame.id;
	let extensionContextId: number | null = null;

	pageSession.on( "Runtime.executionContextCreated", ( { context: executionContext } ) => {
		const isMainFrame = executionContext.auxData?.frameId === mainFrameId;
		if ( executionContext.name === extensionName && isMainFrame ) {
			extensionContextId = executionContext.id;
		}
	} );
	await pageSession.send( "Runtime.enable" );
	const settle = () => page.waitForTimeout( settleMs );
	const { windowId } = await pageSession.send( "Browser.getWindowForTarget" );

	const fitWindowToViewport = async () => {
		for ( let attempt = 0; attempt < fitAttempts; attempt++ ) {
			const { result } = await pageSession.send( "Runtime.evaluate", {
				expression: "( { width: innerWidth, height: innerHeight } )",
				returnByValue: true
			} );
			const inner = result.value as typeof viewportSize;
			if ( inner.width === viewportSize.width && inner.height === viewportSize.height ) {
				return;
			}
			const { bounds } = await browserSession.send( "Browser.getWindowBounds", { windowId } );
			await browserSession.send( "Browser.setWindowBounds", {
				windowId,
				bounds: {
					width: ( bounds.width ?? 0 ) + viewportSize.width - inner.width,
					height: ( bounds.height ?? 0 ) + viewportSize.height - inner.height
				}
			} );
			await page.waitForTimeout( targetPollMs );
		}
		throw new Error( "The window never fit the test viewport" );
	};

	const isInjected = async () => await page.locator( hostTagName ).count() > 0;

	await worker.evaluate(
		`chrome.storage.local.set( { preferences: ${JSON.stringify( testPreferences )} } )`
	);

	for ( let attempt = 0; attempt < targetAttempts; attempt++ ) {
		const registered = await worker.evaluate<number>(
			"chrome.scripting.getRegisteredContentScripts().then( ( scripts ) => scripts.length )"
		);
		if ( registered > 0 ) break;
		await page.waitForTimeout( targetPollMs );
	}
	await page
		.goto(
			/^https?:/.test( fixturePath ) ? fixturePath : `${fixtureOrigin}/${fixturePath}`
		)
		.catch( async ( error: unknown ) => {
			await browser.close();
			await fixtureServer.stop( true );
			throw error;
		} );
	await settle();
	await fitWindowToViewport();

	let messageId = 0;
	const replies = new Map<number, ( reply: CdpReply ) => void>();
	browserSession.on( "Target.receivedMessageFromTarget", ( { message } ) => {
		const reply: CdpReply = JSON.parse( message );
		replies.get( reply.id )?.( reply );
		replies.delete( reply.id );
	} );

	const findTarget = async ( matches: ( target: TargetInfo ) => boolean ) => {
		for ( let attempt = 0; attempt < targetAttempts; attempt++ ) {
			const { targetInfos } = await browserSession.send( "Target.getTargets", {
				filter: [ {} ]
			} );
			const target = targetInfos.find( matches );
			if ( target ) return target;
			await page.waitForTimeout( targetPollMs );
		}
		throw new Error( "Target not found" );
	};

	const sendToTarget = async ( targetId: string, method: string, params: object ) => {
		const { sessionId } = await browserSession.send( "Target.attachToTarget", {
			targetId,
			flatten: false
		} );
		const id = ++messageId;
		const reply = new Promise<CdpReply>( ( resolve ) => replies.set( id, resolve ) );
		await browserSession.send( "Target.sendMessageToTarget", {
			sessionId,
			message: JSON.stringify( { id, method, params } )
		} );
		const answer = await reply;
		await browserSession.send( "Target.detachFromTarget", { sessionId } ).catch( () => {} );
		return answer;
	};

	const evaluateInTarget = async <Result>( targetId: string, expression: string ) => {
		const { result, error } = await sendToTarget( targetId, "Runtime.evaluate", {
			expression,
			awaitPromise: true,
			returnByValue: true,
			userGesture: true
		} );
		if ( error || result?.exceptionDetails ) {
			throw new Error( JSON.stringify( error ?? result?.exceptionDetails ) );
		}
		return result?.result?.value as Result;
	};

	const screenshotDevtools = async ( path: string ) => {
		const frontEnd = await findTarget( ( target ) =>
			target.type === "page" && target.url.startsWith( "devtools://" )
		);
		const { result } = await sendToTarget( frontEnd.targetId, "Page.captureScreenshot", {} );
		const data = result?.data;
		if ( data ) await Bun.write( path, Buffer.from( data, "base64" ) );
	};

	const tabTargetId = async () =>
		( await findTarget( ( target ) => target.type === "tab" && target.url === page.url() ) )
			.targetId;

	const inPopup = async <Result>( body: string ) => {
		await browserSession.send( "Extensions.triggerAction", {
			id: extensionId,
			targetId: await tabTargetId()
		} );
		const popup = await findTarget( ( target ) => target.url.includes( "pages/popup.html" ) );
		return evaluateInTarget<Result>(
			popup.targetId,
			`( async () => {
			${pageHelpers}
			await waitFor( () => document.querySelector( "label.switch input" ) );
			${body}
		} )()`
		);
	};

	let hasStartedSelect = false;

	const startWithSelect = async ( evaluate: ( body: string ) => Promise<unknown> ) => {
		if ( hasStartedSelect || !await eventually( isInjected, Boolean ) ) return;
		hasStartedSelect = true;
		await evaluate( `
			const port = chrome.runtime.connect( { name: "sidePanel" } );
			port.postMessage( { kind: "mode", tabId: chrome.devtools.inspectedWindow.tabId, mode: "select" } );
			await new Promise( ( resolve ) => setTimeout( resolve, 100 ) );
			port.disconnect();
		` );
		await settle();
	};

	const openStyleTools = async () => {
		const frontEnd = await findTarget( ( target ) =>
			target.type === "page" && target.url.startsWith( "devtools://" )
		);
		await evaluateInTarget(
			frontEnd.targetId,
			`( async () => {
				const legacy = await import( "./ui/legacy/legacy.js" );
				const view = legacy.InspectorView.InspectorView.instance();
				const ours = view.tabbedPane.tabs.map( ( tab ) => tab.id ).find( ( id ) => id.endsWith( "StyleTools" ) );
				await view.showPanel( ours );
				return true;
			} )()`
		);
		const panelPage = await findTarget( ( target ) =>
			target.url === `${extensionOrigin}/pages/devtools/panel.html`
		);
		const run = <Result>( body: string ) =>
			evaluateInTarget<Result>(
				panelPage.targetId,
				`( async () => { ${pageHelpers} ${body} } )()`
			);
		await run( `await waitFor( () => document.querySelector( ".viewTab" ) );` );
		await startWithSelect( run );
		await fitWindowToViewport();
		return Object.assign( run, {
			view: async ( name: string ) => {
				await run( `
					const name = ${JSON.stringify( name )};
					await waitFor( () => document.querySelector( ".viewTab" ) );
					const tab = byText( ".viewTab", name );
					if ( tab ) return tab.click();
					document.querySelector( "[aria-label='More views']" ).click();
					( await waitFor( () => byText( ".menuItem", name ) ) ).click();
				` );
				await settle();
			},
			text: () =>
				run<string>( `return document.body?.innerText.replace( /\\s+/g, " " ) ?? "";` )
		} );
	};

	const inTarget = async ( matches: ( target: TargetInfo ) => boolean ) => {
		const target = await findTarget( matches );
		return <Result>( body: string ) =>
			evaluateInTarget<Result>(
				target.targetId,
				`( async () => { ${pageHelpers} ${body} } )()`
			);
	};

	const inDevtoolsPage = () =>
		inTarget( ( target ) => target.url === `${extensionOrigin}/pages/devtools/devtools.html` );

	const openPanel = async () => {
		const devtoolsPage = await inDevtoolsPage();
		await devtoolsPage(
			`return chrome.runtime.sendMessage( { type: "showLayer", tabId: chrome.devtools.inspectedWindow.tabId } );`
		);
		if ( !await eventually( isInjected, Boolean ) ) {
			throw new Error( "StyleTools did not open" );
		}
		await startWithSelect( devtoolsPage );
	};

	const closeDevtools = async () => {
		const frontEnd = await findTarget( ( target ) =>
			target.type === "page" && target.url.startsWith( "devtools://" )
		);
		await browserSession.send( "Target.closeTarget", { targetId: frontEnd.targetId } );
		await settle();
	};

	const inPanel = async <Result>( body: string ) => {
		if ( extensionContextId === null ) throw new Error( "StyleTools is not injected" );
		const { result, exceptionDetails } = await pageSession.send( "Runtime.evaluate", {
			expression: `( async () => {
				const panel = chrome.dom.openOrClosedShadowRoot( document.querySelector( "${hostTagName}" ) );
				const byText = ( selector, text ) =>
					[ ...panel.querySelectorAll( selector ) ].find( ( element ) => element.textContent.trim() === text );
				${waitForHelper}
				${body}
			} )()`,
			contextId: extensionContextId,
			timeout: panelScriptTimeoutMs,
			awaitPromise: true,
			returnByValue: true
		} );
		if ( exceptionDetails ) {
			throw new Error( exceptionDetails.exception?.description ?? exceptionDetails.text );
		}
		return result.value as Result;
	};

	const clickInPanel = async ( findElement: string ) => {
		const rect = await inPanel<PanelRect | null>( `
			const element = ${findElement};
			if ( !element ) return null;
			element.scrollIntoView( { block: "nearest" } );
			const { x, y, width, height } = element.getBoundingClientRect();
			return { x, y, width, height };
		` );
		if ( !rect ) throw new Error( `Panel element not found: ${findElement}` );
		await page.mouse.click( rect.x + rect.width / 2, rect.y + rect.height / 2 );
		await settle();
	};

	const drag = async ( from: [ number, number ], to: [ number, number ] ) => {
		await page.mouse.move( ...from );
		await page.mouse.down();
		await page.mouse.move( ( from[0] + to[0] ) / 2, ( from[1] + to[1] ) / 2 );
		await page.mouse.move( ...to );
		await page.mouse.up();
		await settle();
	};

	const close = async () => {
		await browser.close();
		await fixtureServer.stop( true );
	};

	return {
		page,
		worker,
		extensionOrigin,
		fixtureOrigin,
		inPopup,
		openStyleTools,
		closeDevtools,
		screenshotDevtools,
		findTarget,
		sendToTarget,
		inTarget,
		openPanel,
		inPanel,
		clickInPanel,
		drag,
		settle,
		close
	};
};

export type TestSession = Awaited<ReturnType<typeof openTestSession>>;

export const runTest = async (
	name: string,
	test: ( session: TestSession ) => Promise<void>,
	fixturePath?: string,
	timeoutMs = testTimeoutMs,
	sessionOptions: SessionOptions = {}
) => {
	const session = await openTestSession( fixturePath, sessionOptions );
	const timeout = setTimeout( () => {
		console.error( `timeout ${name}` );
		void session.close().finally( () => process.exit( 1 ) );
	}, timeoutMs );
	try {
		await session.openPanel();
		await test( session );
		console.log( `pass ${name}` );
	} finally {
		clearTimeout( timeout );
		await session.close();
	}
};
