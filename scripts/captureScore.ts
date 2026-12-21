import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Frame, Page } from "playwright";
import type { TestSession } from "../tests/harness.ts";
import { openTestSession } from "../tests/harness.ts";
import type { ImageDifference } from "../tests/imageDifference.ts";
import { flatMatchOf, imageDifference, weightedMatchOf } from "../tests/imageDifference.ts";
import type { Aim, Box, Picked, PickedCandidate } from "./captureCandidates.ts";
import { aimCall, boxCall, pickCall, releaseCoversCall } from "./captureCandidates.ts";
import { settleMsOf, sitesMatching } from "./matrixSites.ts";

type Point = { x: number; y: number };

type CandidateSource = {
	where: string;
	run: <Result>( expression: string ) => Promise<Result>;
	offset: () => Promise<Point>;
	allowsSteps: boolean;
};

type Candidate = PickedCandidate & { source: CandidateSource; index: number };

type Outcome = {
	site: string;
	index: number;
	kind: PickedCandidate["kind"];
	label: string;
	result: string;
	match: number | null;
	flatMatch: number | null;
	difference: ImageDifference | null;
	usedCover?: string;
	failedFonts?: string[];
	captureMs?: number;
	elements?: number;
};

const outputDirectory = process.env.CAPTURE_SCORE_OUT ?? "artifacts/captureScore";
const minimumSettleMs = 5000;
const defaultSettleMs = 25_000;
const frameSettleMs = 10_000;
const pickEveryMs = 1000;
const stableReads = 3;
const fewCandidates = 3;
const siteTimeoutMs = 4 * 60_000;
const scrollSettleMs = 800;
const pixelTolerance = 24;
const maxShift = 1;
const edgeWeight = 4;
const panelRefreshMs = 3000;
const backdropWaitMs = 6000;
const maxControls = 5;
const maxCards = 3;
const maxAimDrift = 1;
const movedWhileAiming = "skipped: moved while aiming";
const noOffset: Point = { x: 0, y: 0 };

const movedSince = ( aimed: Box, box: Box | null ) =>
	!box
	|| [
		box.left - aimed.left,
		box.top - aimed.top,
		box.width - aimed.width,
		box.height - aimed.height
	]
		.some( ( change ) => Math.abs( change ) > maxAimDrift );

const shifted = <Shape extends Box>( box: Shape, { x, y }: Point ): Shape => ( {
	...box,
	left: box.left + x,
	top: box.top + y
} );

const fitsViewport = async ( page: Page, { left, top, width, height }: Box ) => {
	const [ viewportWidth = 0, viewportHeight = 0 ] = await page.evaluate<number[]>(
		"[ innerWidth, innerHeight ]"
	);
	return left >= 0 && top >= 0 && left + width <= viewportWidth && top + height <= viewportHeight;
};

const setOurUiHidden = ( page: Page, hidden: boolean ) =>
	page.evaluate(
		hidden
			? `document.querySelector( "style-tools" )?.style.setProperty( "visibility", "hidden", "important" )`
			: `document.querySelector( "style-tools" )?.style.removeProperty( "visibility" )`
	);

const slugOf = ( url: string ) =>
	new URL( url ).host.replace( /^www\./, "" ) + new URL( url ).pathname.replace( /\W+/g, "-" );

const percent = ( value: number ) => `${( value * 100 ).toFixed( 1 )}%`;

const firstLineOf = ( error: unknown ) => String( error ).split( "\n" )[0] ?? "";

const siteOutcome = ( url: string, result: string ): Outcome => ( {
	site: url,
	index: -1,
	kind: "control",
	label: "",
	result,
	match: null,
	flatMatch: null,
	difference: null
} );

const siteFailure = ( url: string, error: unknown ) =>
	siteOutcome( url, `site failed: ${firstLineOf( error )}` );

const delay = ( milliseconds: number ) =>
	new Promise( ( resolve ) => setTimeout( resolve, milliseconds ) );

const waitForCandidates = async (
	source: CandidateSource,
	{ minimumMs, maximumMs }: { minimumMs: number; maximumMs: number }
) => {
	const started = Date.now();
	let latest: Picked = { found: 0, candidates: [] };
	let streak = 0;
	for ( ;; ) {
		const picked = await source
			.run<Picked>( pickCall( maxControls, maxCards ) )
			.catch( () => ( { found: 0, candidates: [] } ) );
		streak = picked.found === latest.found ? streak + 1 : 1;
		latest = picked;
		const elapsed = Date.now() - started;
		const isSettled = latest.found > 0 && streak >= stableReads && elapsed >= minimumMs;
		if ( isSettled || elapsed >= maximumMs ) return latest.candidates;
		await delay( pickEveryMs );
	}
};

const topSource = ( session: TestSession ): CandidateSource => ( {
	where: "page",
	run: <Result>( expression: string ) =>
		session.inPanel<Result>( `return await ( ${expression} );` ),
	offset: async () => noOffset,
	allowsSteps: true
} );

const visibleArea = async ( frame: Frame ) => {
	const handle = await frame.frameElement().catch( () => null );
	const box = await handle?.boundingBox().catch( () => null );
	if ( !box ) return 0;
	const width = Math.max( 0, Math.min( box.x + box.width, 1200 ) - Math.max( box.x, 0 ) );
	const height = Math.max( 0, Math.min( box.y + box.height, 800 ) - Math.max( box.y, 0 ) );
	return width * height;
};

const contentOriginOf = async ( frame: Frame ): Promise<Point> => {
	const handle = await frame.frameElement();
	await handle.scrollIntoViewIfNeeded().catch( () => undefined );
	return await handle.evaluate( ( element: Element ) => {
		const box = element.getBoundingClientRect();
		const style = getComputedStyle( element );
		return {
			x: box.left + element.clientLeft + parseFloat( style.paddingLeft ),
			y: box.top + element.clientTop + parseFloat( style.paddingTop )
		};
	} );
};

const largestFrameSource = async ( page: Page ): Promise<CandidateSource | null> => {
	const frames = page.mainFrame().childFrames();
	const areas = await Promise.all( frames.map( visibleArea ) );
	const largest = frames
		.map( ( frame, index ) => ( { frame, area: areas[index] ?? 0 } ) )
		.filter( ( { area } ) => area > 0 )
		.sort( ( first, second ) => second.area - first.area )[0];
	if ( !largest ) return null;
	const { frame } = largest;
	return {
		where: `frame ${frame.url()}`,
		run: <Result>( expression: string ) => frame.evaluate<Result>( expression ),
		offset: () => contentOriginOf( frame ),
		allowsSteps: false
	};
};

const candidatesIn = ( source: CandidateSource, picked: PickedCandidate[] ): Candidate[] =>
	picked.map( ( candidate, index ) => ( { ...candidate, source, index } ) );

const findCandidates = async ( session: TestSession, url: string ) => {
	const source = topSource( session );
	const top = candidatesIn(
		source,
		await waitForCandidates( source, {
			minimumMs: minimumSettleMs,
			maximumMs: settleMsOf( url, defaultSettleMs )
		} )
	);
	if ( top.length >= fewCandidates ) return top;
	const frameSource = await largestFrameSource( session.page );
	if ( !frameSource ) return top;
	const inFrame = await waitForCandidates( frameSource, {
		minimumMs: 0,
		maximumMs: frameSettleMs
	} );
	return [ ...top, ...candidatesIn( frameSource, inFrame ) ];
};

const scoreCandidates = async (
	session: TestSession,
	url: string,
	outcomes: Outcome[]
) => {
	const { page, inPanel } = session;
	const directory = join( outputDirectory, slugOf( url ) );
	await mkdir( directory, { recursive: true } );
	const styleTools = await session.openStyleTools();
	await styleTools.view( "Components" );
	const candidates = await findCandidates( session, url );
	if ( candidates.length === 0 ) {
		console.log( "  no candidates found" );
		outcomes.push( siteFailure( url, "no candidates found" ) );
		return;
	}
	await styleTools(
		`document.querySelector( "[aria-label='Tools'] button[aria-label='Capture']" ).click();`
	);
	const preview = await page.context().newPage();

	const outcomeOf = (
		order: number,
		result: string,
		difference: ImageDifference | null = null
	): Outcome => ( {
		site: url,
		index: order,
		kind: candidates[order]?.kind ?? "control",
		label: candidates[order]?.label ?? "",
		result,
		match: difference ? weightedMatchOf( difference ) : null,
		flatMatch: difference ? flatMatchOf( difference ) : null,
		difference
	} );

	const scoreCandidate = async ( order: number ) => {
		const candidate = candidates[order];
		if ( !candidate ) return outcomeOf( order, "skipped: gone from the list" );
		const { source, index } = candidate;
		const aimed = await source.run<Aim>( aimCall( index, scrollSettleMs ) );
		if ( "skipped" in aimed ) return outcomeOf( order, `skipped: ${aimed.skipped}` );
		if ( aimed.steps > 0 && !source.allowsSteps ) {
			return outcomeOf( order, "skipped: promotes to a part inside a frame" );
		}
		const offset = await source.offset();
		const aim = shifted( aimed, offset );
		if ( !await fitsViewport( page, aim ) ) {
			return outcomeOf( order, "skipped: doesn't fit the viewport" );
		}
		const x = aimed.x + offset.x;
		const y = aimed.y + offset.y;
		const usedCover = aim.usedCover ? { usedCover: aim.usedCover } : {};
		await page.mouse.move( 1, 1 );
		await setOurUiHidden( page, true );
		const live = await page.screenshot( {
			clip: { x: aim.left, y: aim.top, width: aim.width, height: aim.height }
		} );
		await setOurUiHidden( page, false );

		const previousDocument = await styleTools<string>(
			`return document.querySelector( '[aria-label="States"] iframe' )?.getAttribute( "srcdoc" ) ?? "";`
		);
		await inPanel( `panel.querySelector( ".toast" ).textContent = "";` );
		await page.mouse.move( x, y, { steps: 2 } );
		await page.waitForTimeout( 150 );
		for ( let step = 0; step < aim.steps; step++ ) await page.keyboard.press( "ArrowUp" );
		const clickedAt = performance.now();
		await page.mouse.click( x, y );
		const clicked = await source.run<Box | null>( boxCall( index ) );
		const toast = await inPanel<string>(
			`return await waitFor( () => /Captured|couldn't/.test( panel.querySelector( ".toast" ).textContent ) && panel.querySelector( ".toast" ).textContent, 15000 ).catch( () => "no capture, the toast says " + JSON.stringify( panel.querySelector( ".toast" ).textContent ) );`
		);
		if ( movedSince( aimed, clicked ) ) return outcomeOf( order, movedWhileAiming );
		if ( !/Captured/.test( toast ) ) return { ...outcomeOf( order, toast ), ...usedCover };
		const captureMs = Math.round( performance.now() - clickedAt );
		const previewDocument = await styleTools<string | null>(
			`const read = () => document.querySelector( '[aria-label="States"] iframe' )?.getAttribute( "srcdoc" ) ?? null;
			await waitFor( () => read() && read() !== ${
				JSON.stringify( previousDocument )
			}, ${panelRefreshMs} ).catch( () => null );
			await waitFor( () => read()?.includes( 'url("data:image/png' ), ${backdropWaitMs} ).catch( () => null );
			return read();`
		);
		if ( !previewDocument ) return outcomeOf( order, "no preview in DevTools" );

		await preview.setViewportSize( {
			width: Math.max( 1200, Math.ceil( aim.width ) + 200 ),
			height: Math.max( 800, Math.ceil( aim.height ) + 200 )
		} );
		await preview.setContent( previewDocument, { waitUntil: "load" } );
		const failedFonts = await preview.evaluate<string[]>(
			"document.fonts.ready.then( () => [ ...new Set( [ ...document.fonts ].filter( ( font ) => font.status === 'error' ).map( ( font ) => font.family ) ) ] )"
		);
		const root = preview.locator( "body > :first-child" );
		const capturedBox = await root.boundingBox();
		if ( !capturedBox ) return outcomeOf( order, "the capture renders nothing" );
		const captured = await root.screenshot();
		const elements = await preview.evaluate<number>(
			`document.querySelectorAll( "body > :first-child, body > :first-child *" ).length`
		);
		await Bun.write( join( directory, `${order}-live.png` ), live );
		await Bun.write( join( directory, `${order}-captured.png` ), captured );
		await Bun.write( join( directory, `${order}-captured.html` ), previewDocument );
		const difference = await imageDifference( preview, live, captured, {
			tolerance: pixelTolerance,
			maxShift,
			edgeWeight
		} );
		const sizeDiffers = Math.abs( aim.width - capturedBox.width ) > maxShift
			|| Math.abs( aim.height - capturedBox.height ) > maxShift;
		const sizes = `${Math.round( aim.width )}×${Math.round( aim.height )} live, ${
			Math.round( capturedBox.width )
		}×${Math.round( capturedBox.height )} captured`;
		const fonts = failedFonts.length > 0 ? ` (fonts failed: ${failedFonts.join( ", " )})` : "";
		const cover = aim.usedCover ? ` (through ${aim.usedCover})` : "";
		const where = source.allowsSteps ? "" : ` (${source.where})`;
		const facts = ` [${elements} elements, ${captureMs} ms]`;
		return {
			...outcomeOf(
				order,
				`${
					sizeDiffers
						? `size differs: ${sizes}`
						: "compared"
				}${facts}${fonts}${cover}${where}`,
				difference
			),
			...usedCover,
			failedFonts,
			captureMs,
			elements
		};
	};

	const scoreWithRetry = async ( order: number ) => {
		try {
			const first = await scoreCandidate( order );
			return first.result === movedWhileAiming ? await scoreCandidate( order ) : first;
		} finally {
			await candidates[order]?.source.run( releaseCoversCall() ).catch( () => undefined );
		}
	};

	for ( let order = 0; order < candidates.length; order++ ) {
		const outcome = await scoreWithRetry( order ).catch( ( error: unknown ) =>
			outcomeOf( order, `error: ${firstLineOf( error )}` )
		);
		outcomes.push( outcome );
		const match = outcome.match === null || outcome.flatMatch === null
			? ""
			: ` ${percent( outcome.match )} (flat ${percent( outcome.flatMatch )})`;
		console.log( `  ${outcome.kind} ${outcome.label}: ${outcome.result}${match}` );
	}
	await preview.close();
};

const scoreSite = async ( url: string ): Promise<Outcome[]> => {
	const outcomes: Outcome[] = [];
	const opened: { session: TestSession | null } = { session: null };
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timedOut = new Promise<"timed out">( ( resolve ) => {
		timer = setTimeout( () => resolve( "timed out" ), siteTimeoutMs );
	} );
	const scoring = ( async () => {
		const session = await openTestSession( url );
		opened.session = session;
		await scoreCandidates( session, url, outcomes );
	} )();
	scoring.catch( () => undefined );
	try {
		const finished = await Promise.race( [
			scoring.then( () => "scored" as const ),
			timedOut
		] );
		if ( finished === "timed out" ) {
			console.log( "  timed out" );
			outcomes.push( siteOutcome( url, "timed out" ) );
		}
	} catch ( error ) {
		outcomes.push( siteFailure( url, error ) );
	} finally {
		clearTimeout( timer );
		await opened.session?.close();
	}
	return outcomes;
};

const average = ( values: number[] ) =>
	values.length === 0 ? null : values.reduce( ( sum, value ) => sum + value, 0 ) / values.length;

const matchesOf = ( outcomes: Outcome[], read: ( outcome: Outcome ) => number | null ) =>
	outcomes.flatMap( ( outcome ) => {
		const value = read( outcome );
		return value === null ? [] : [ value ];
	} );

const meanText = ( values: number[] ) => {
	const mean = average( values );
	return mean === null ? "  -  " : percent( mean ).padStart( 6 );
};

await rm( outputDirectory, { recursive: true, force: true } );
await mkdir( outputDirectory, { recursive: true } );

const all: Outcome[] = [];
for ( const url of sitesMatching( process.argv.slice( 2 ) ) ) {
	console.log( url );
	all.push( ...await scoreSite( url ) );
	await Bun.write( join( outputDirectory, "score.json" ), JSON.stringify( all, null, "\t" ) );
}

const scored = all.filter( ( outcome ) => outcome.match !== null );
console.log( "\nweighted  flat" );
for ( const site of new Set( all.map( ( outcome ) => outcome.site ) ) ) {
	const ofSite = all.filter( ( outcome ) => outcome.site === site );
	const weighted = matchesOf( ofSite, ( outcome ) => outcome.match );
	const flat = matchesOf( ofSite, ( outcome ) => outcome.flatMatch );
	console.log(
		`${meanText( weighted )}  ${meanText( flat )}  ${weighted.length}/${ofSite.length}  ${site}`
	);
}
const overall = average( matchesOf( scored, ( outcome ) => outcome.match ) );
const overallFlat = average( matchesOf( scored, ( outcome ) => outcome.flatMatch ) );
console.log(
	`\n${
		overall === null || overallFlat === null
			? "nothing scored"
			: `${percent( overall )} overall (flat ${percent( overallFlat )})`
	} over ${scored.length} captures, ${
		scored.filter( ( outcome ) => outcome.result.startsWith( "size differs" ) ).length
	} with a different size, ${
		scored.filter( ( outcome ) => outcome.usedCover ).length
	} through a cover`
);
