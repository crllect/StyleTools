import assert from "node:assert/strict";
import { eventually, runTest } from "./harness.ts";

type FrameReport = {
	frameId: number;
	name: string;
	url: string;
	origin: string;
	bootstrap: boolean;
	runtime: boolean;
	timers: Record<string, boolean>;
};

const scriptlessFrameIds = [
	"none-same",
	"none-cross",
	"none-srcdoc",
	"sameOrigin-same",
	"sameOrigin-cross",
	"sameOrigin-srcdoc"
];

const scriptedFrameIds = [ "scripts-same", "scripts-cross", "scripts-srcdoc" ];

const frameIds = [ ...scriptlessFrameIds, ...scriptedFrameIds ];

const blockedScript = /Blocked script execution/;

const pauseButton = `document.querySelector( "[aria-label='Tools'] button[aria-label='Pause']" )`;

const isolatedReport = `async () => {
	const fired = ( start ) => new Promise( ( resolve ) => {
		const timer = setTimeout( () => resolve( false ), 1000 );
		start( () => {
			clearTimeout( timer );
			resolve( true );
		} );
	} );
	const messageFired = fired( ( done ) => {
		addEventListener( "message", ( event ) => event.data === "st-sandbox-probe" && done(), { once: true } );
		postMessage( "st-sandbox-probe", "*" );
	} );
	const runtime = await chrome.runtime.sendMessage( { type: "frameAgentReady" } )
		.then( ( state ) => typeof state === "object" && state !== null, () => false );
	const timers = {
		message: await messageFired,
		animationFrame: await fired( ( done ) => requestAnimationFrame( done ) ),
		timeout: await fired( ( done ) => setTimeout( done, 0 ) ),
		mutation: await fired( ( done ) => {
			const observer = new MutationObserver( () => {
				observer.disconnect();
				done();
			} );
			observer.observe( document.body, { attributes: true } );
			document.body.setAttribute( "data-st-probe", "1" );
			document.body.removeAttribute( "data-st-probe" );
		} ),
		resize: await fired( ( done ) => {
			const observer = new ResizeObserver( () => {
				observer.disconnect();
				done();
			} );
			observer.observe( document.body );
		} )
	};
	return {
		url: location.href,
		origin: location.origin,
		name: window.name,
		bootstrap: Boolean( window.styleToolsBootstrap ),
		runtime,
		timers
	};
}`;

await runTest(
	"framesSandbox",
	async ( { page, worker, openStyleTools, settle, inPopup } ) => {
		const blocked: string[] = [];
		page.on( "console", ( message ) => {
			if ( blockedScript.test( message.text() ) ) blocked.push( message.text() );
		} );
		await eventually(
			() => page.evaluate<boolean>( "Boolean( window.framesBuilt )" ),
			Boolean
		);
		const sandboxOf = () =>
			page.evaluate<string[]>(
				`${
					JSON.stringify( frameIds )
				}.map( ( id ) => document.getElementById( id ).getAttribute( "sandbox" ) )`
			);
		const sandboxBefore = await sandboxOf();
		const sandboxByName = new Map(
			sandboxBefore.map( ( sandbox, index ) => [ frameIds[index], sandbox ] as const )
		);
		const canRunScripts = ( report: FrameReport ) => {
			const sandbox = sandboxByName.get( report.name ) ?? null;
			return sandbox === null || sandbox.split( " " ).includes( "allow-scripts" );
		};
		const clearBlocked = () => {
			blocked.length = 0;
		};
		const tabId = await worker.evaluate<number>(
			`chrome.tabs.query( {} ).then( ( tabs ) => tabs.find( ( tab ) => /frames-sandbox/.test( tab.url ?? "" ) )?.id ?? -1 )`
		);
		const frameReports = () =>
			worker.evaluate<FrameReport[]>( `chrome.scripting.executeScript( {
				target: { tabId: ${tabId}, allFrames: true },
				func: ${isolatedReport}
			} ).then( ( results ) => results.map( ( { frameId, result } ) => ( { frameId, ...result } ) ) )` );
		const checkReports = async ( phase: string ) => {
			const reports = await eventually(
				frameReports,
				( found ) =>
					found.filter( ( { frameId } ) => frameId !== 0 ).length
						=== frameIds.length,
				8000
			);
			console.table(
				reports.map( ( report ) => ( {
					frameId: report.frameId,
					name: report.name,
					url: report.url,
					origin: report.origin,
					bootstrap: report.bootstrap,
					runtime: report.runtime,
					runsScripts: canRunScripts( report ),
					...report.timers
				} ) )
			);
			const children = reports.filter( ( { frameId } ) => frameId !== 0 );
			assert.equal(
				children.length,
				frameIds.length,
				`every sandboxed frame answers the worker (${phase})`
			);
			for ( const report of children ) {
				assert.ok(
					report.bootstrap,
					`bootstrap runs in ${report.url} (${report.origin}) (${phase})`
				);
				assert.ok( report.runtime, `chrome.runtime works in ${report.url} (${phase})` );
			}
			assert.equal(
				children.filter( ( report ) => !canRunScripts( report ) ).length,
				scriptlessFrameIds.length,
				`only the frames without allow-scripts can't run scripts (${phase})`
			);
			const top = reports.find( ( { frameId } ) => frameId === 0 );
			assert.ok( top && canRunScripts( top ), `the top page runs scripts (${phase})` );
			return reports;
		};
		const hookedFrames = ( frameIdsToCheck: number[] ) =>
			worker.evaluate<boolean[]>( `chrome.scripting.executeScript( {
				target: { tabId: ${tabId}, frameIds: ${JSON.stringify( frameIdsToCheck )} },
				world: "MAIN",
				func: () => Reflect.get( window, Symbol.for( "styleTools.timeScale" ) ) === true
			} ).then( ( results ) => results.map( ( { result } ) => result === true ) )` );
		const expectHooks = async ( reports: FrameReport[], phase: string ) => {
			const scriptable = reports.filter( canRunScripts ).map( ( { frameId } ) => frameId );
			assert.deepEqual(
				await eventually(
					() => hookedFrames( scriptable ),
					( hooked ) => hooked.every( Boolean )
				),
				scriptable.map( () => true ),
				`the timeScale hook reaches every frame that runs scripts, and the top (${phase})`
			);
		};
		const pointInside = ( id: string ) =>
			page.evaluate<{ x: number; y: number }>( `( () => {
				const rect = document.getElementById( ${
				JSON.stringify( id )
			} ).getBoundingClientRect();
				return { x: rect.left + 2 + 12 + 20, y: rect.top + 2 + 12 + 10 };
			} )()` );
		const selectButtonIn = async ( id: string ) => {
			const box = await pointInside( id );
			await page.mouse.move( box.x, box.y );
			await settle();
			await page.mouse.click( box.x, box.y );
			await settle();
			const selector = await eventually(
				() =>
					styleTools<string>(
						`return document.querySelector( ".selectionHeader .selector" )?.textContent ?? "";`
					),
				( text ) => /#sandbox-button/.test( text )
			);
			assert.match( selector, /#sandbox-button/, `a button inside ${id} is selected` );
		};
		const setPaused = async ( paused: boolean ) => {
			await styleTools( `
				const button = await waitFor( () => ${pauseButton} );
				if ( button.getAttribute( "aria-pressed" ) !== "${paused}" ) button.click();
				await waitFor( () => ${pauseButton}.getAttribute( "aria-pressed" ) === "${paused}" );
			` );
			await page.waitForTimeout( 800 );
		};

		await page.waitForTimeout( 1500 );
		clearBlocked();
		const styleTools = await openStyleTools();
		const phaseOne = await checkReports( "registered at page start" );
		await expectHooks( phaseOne, "registered at page start" );
		await styleTools.view( "Inspect" );
		for ( const id of frameIds ) {
			await selectButtonIn( id );
			const variables = await eventually(
				() =>
					styleTools<string>(
						`return document.querySelector( "[aria-label=Variables]" )?.textContent ?? "";`
					),
				( text ) => text.includes( "--sandbox-accent" )
			);
			assert.match( variables, /--sandbox-accent/, `variables are read inside ${id}` );
			await styleTools(
				`[ ...document.querySelectorAll( "[aria-label='Forced state'] button" ) ].find( ( button ) => button.textContent.trim() === "Hover" ).click();`
			);
			await settle();
			const hovered = await eventually(
				() =>
					worker.evaluate<string[]>( `chrome.scripting.executeScript( {
					target: { tabId: ${tabId}, allFrames: true },
					func: () => {
						const button = document.getElementById( "sandbox-button" );
						return button ? getComputedStyle( button ).backgroundColor : null;
					}
				} ).then( ( results ) => results.map( ( { result } ) => result ).filter( Boolean ) )` ),
				( colors ) => colors.includes( "rgb(250, 200, 0)" )
			);
			assert.ok(
				hovered.includes( "rgb(250, 200, 0)" ),
				`the forced hover state reaches ${id}`
			);
			await styleTools(
				`[ ...document.querySelectorAll( "[aria-label='Forced state'] button" ) ].find( ( button ) => button.textContent.trim() === "Default" ).click();`
			);
			await settle();
		}
		await setPaused( true );
		await setPaused( false );
		assert.deepEqual(
			blocked,
			[],
			"StyleTools tries no script where scripts can't run while it works"
		);

		await inPopup( `
			const toggle = await waitFor( () =>
				[ ...document.querySelectorAll( "label.switch" ) ]
					.find( ( label ) => label.textContent.includes( "Premature injection" ) )
			);
			const input = toggle.querySelector( "input" );
			if ( input.checked ) input.click();
			await waitFor( () => !input.checked );
			return true;
		` );
		await eventually(
			() =>
				worker.evaluate<number>(
					"chrome.scripting.getRegisteredContentScripts().then( ( scripts ) => scripts.length )"
				),
			( count ) => count === 0
		);
		await page.bringToFront();
		await page.reload();
		await eventually(
			() => page.evaluate<boolean>( "Boolean( window.framesBuilt )" ),
			Boolean
		);
		assert.equal(
			await eventually(
				() => page.locator( "style-tools" ).count(),
				( count ) => count === 1,
				8000
			),
			1,
			"StyleTools comes back after the reload"
		);
		await eventually(
			frameReports,
			( found ) =>
				found.filter( ( report ) => report.frameId !== 0 && report.bootstrap ).length
					=== frameIds.length,
			8000
		);
		const injected = await checkReports( "injected while open in DevTools" );
		await page.waitForTimeout( 1500 );
		clearBlocked();
		await expectHooks( injected, "injected while open in DevTools" );
		await styleTools( `
			const port = chrome.runtime.connect( { name: "sidePanel" } );
			port.postMessage( { kind: "mode", tabId: chrome.devtools.inspectedWindow.tabId, mode: "select" } );
			await new Promise( ( resolve ) => setTimeout( resolve, 100 ) );
			port.disconnect();
		` );
		await settle();
		for ( const id of [ "none-cross", "sameOrigin-srcdoc", "scripts-cross" ] ) {
			await selectButtonIn( id );
		}
		await setPaused( true );
		await setPaused( false );
		assert.deepEqual(
			blocked,
			[],
			"injecting into an open tab skips the frames that can't run scripts"
		);

		const [ scriptless ] = injected.filter( ( report ) => !canRunScripts( report ) );
		if ( !scriptless ) throw new Error( "No frame without scripts" );
		await worker.evaluate( `chrome.scripting.executeScript( {
			target: { tabId: ${tabId}, frameIds: [ ${scriptless.frameId} ] },
			world: "MAIN",
			func: () => true
		} ).then( () => 0, () => 0 )` );
		assert.ok(
			( await eventually( () => Promise.resolve( blocked.length ), ( count ) => count > 0 ) )
				> 0,
			"the console watch sees a main-world attempt in a frame without scripts"
		);
		assert.deepEqual( await sandboxOf(), sandboxBefore, "no sandbox attribute changes" );
	},
	"frames-sandbox.html",
	240_000
);
