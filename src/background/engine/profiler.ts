import { ownStyleIdPrefix } from "../../core/styles/ownSheets";
import { timeScaleEventName } from "../../shared/motion/timeScaleProtocol";
import type { ProfileData } from "../../shared/profile";
import { runOnEngineHost } from "./engineHosts";
import { captureTab } from "./tabShots";

type Collected = Omit<ProfileData, "visuals" | "label" | "createdAt">;

const sessionKey = "styleTools.profileSession";

const startSession = ( key: string, timeScaleEvent: string ) => {
	type Session = {
		start: number;
		entries: Record<string, PerformanceEntry[]>;
		observers: { observer: PerformanceObserver; bucket: string }[];
	};
	const symbol = Symbol.for( key );
	const previous = Reflect.get( window, symbol ) as Session | undefined;
	previous?.observers.forEach( ( { observer } ) => observer.disconnect() );
	const session: Session = {
		start: performance.now(),
		entries: { frames: [], events: [], shifts: [], resources: [], marks: [] },
		observers: []
	};
	const watch = ( type: string, bucket: string, extra: Record<string, unknown> = {} ) => {
		try {
			const observer = new PerformanceObserver( ( list ) =>
				session.entries[bucket]?.push( ...list.getEntries() )
			);
			observer.observe( { type, ...extra } as PerformanceObserverInit );
			session.observers.push( { observer, bucket } );
		} catch {
			return;
		}
	};
	watch( "long-animation-frame", "frames" );
	watch( "event", "events", { durationThreshold: 16 } );
	watch( "layout-shift", "shifts" );
	watch( "resource", "resources" );
	watch( "mark", "marks" );
	watch( "measure", "marks" );
	Reflect.set( window, symbol, session );
	document.dispatchEvent(
		new CustomEvent( timeScaleEvent, {
			detail: JSON.stringify( { kind: "unwrapTimers", enabled: true } )
		} )
	);
	return true;
};

const collectSession = (
	key: string,
	timeScaleEvent: string,
	ownStylePrefix: string
): Collected | null => {
	type Session = {
		start: number;
		entries: Record<string, PerformanceEntry[]>;
		observers: { observer: PerformanceObserver; bucket: string }[];
	};
	const symbol = Symbol.for( key );
	const session = Reflect.get( window, symbol ) as Session | undefined;
	document.dispatchEvent(
		new CustomEvent( timeScaleEvent, {
			detail: JSON.stringify( { kind: "unwrapTimers", enabled: false } )
		} )
	);
	if ( !session ) return null;
	for ( const { observer, bucket } of session.observers ) {
		session.entries[bucket]?.push( ...observer.takeRecords() );
		observer.disconnect();
	}
	Reflect.deleteProperty( window, symbol );
	const duration = performance.now() - session.start;
	const maxSelectorChecks = 6000;
	const maxSample = 20;
	const isOurs = ( url: string ) => url.startsWith( "chrome-extension://" );

	const nameOf = ( node: unknown ) => {
		if ( !( node instanceof Element ) ) return "";
		const id = node.id ? `#${node.id}` : "";
		const classes = [ ...node.classList ].slice( 0, 2 ).map( ( name ) => `.${name}` ).join(
			""
		);
		return `${node.localName}${id}${classes}`;
	};

	const { frames = [], events = [], shifts = [], resources = [], marks = [] } = session.entries;
	type Shift = PerformanceEntry & {
		value: number;
		hadRecentInput: boolean;
		sources?: { node?: Node | null }[];
	};
	const countedShifts = ( shifts as Shift[] ).filter( ( shift ) => !shift.hadRecentInput );

	type ScriptEntry = {
		sourceURL: string;
		sourceFunctionName: string;
		invoker: string;
		duration: number;
		forcedStyleAndLayoutDuration?: number;
	};
	type FrameEntry = PerformanceEntry & { blockingDuration: number; scripts: ScriptEntry[] };
	const longFrames = ( frames as FrameEntry[] ).map( ( frame ) => ( {
		start: frame.startTime - session.start,
		duration: frame.duration,
		blocking: frame.blockingDuration ?? 0,
		scripts: ( frame.scripts ?? [] ).map( ( script ) =>
			isOurs( script.sourceURL )
				? {
					source: "",
					name: "(page timer)",
					invoker: script.invoker,
					duration: script.duration,
					forcedLayout: script.forcedStyleAndLayoutDuration ?? 0
				}
				: {
					source: script.sourceURL,
					name: script.sourceFunctionName,
					invoker: script.invoker,
					duration: script.duration,
					forcedLayout: script.forcedStyleAndLayoutDuration ?? 0
				}
		)
	} ) );
	const timeBySource = new Map<string, number>();
	for ( const frame of longFrames ) {
		for ( const script of frame.scripts ) {
			const source = script.source || script.invoker || "(inline)";
			timeBySource.set( source, ( timeBySource.get( source ) ?? 0 ) + script.duration );
		}
	}

	type EventEntry = PerformanceEntry & { interactionId?: number; target?: Element | null };
	const interactions = ( events as EventEntry[] ).filter( ( event ) =>
		( event.interactionId ?? 0 ) > 0
	);
	const slowest = interactions.reduce<EventEntry | null>(
		( worst, event ) => !worst || event.duration > worst.duration ? event : worst,
		null
	);

	const stateParts =
		/:(hover|focus-visible|focus-within|focus|active|visited|checked|disabled|enabled|target|placeholder-shown)\b|::?(before|after|placeholder|selection|marker|first-line|first-letter|backdrop|-webkit-[a-z-]+|-moz-[a-z-]+)\b/gi;
	const splitSelectors = ( text: string ) => {
		const parts: string[] = [];
		let depth = 0;
		let current = "";
		for ( const character of text ) {
			if ( character === "(" ) depth++;
			if ( character === ")" ) depth--;
			if ( character === "," && depth === 0 ) {
				parts.push( current.trim() );
				current = "";
			} else current += character;
		}
		if ( current.trim() ) parts.push( current.trim() );
		return parts;
	};
	const specificityOf = ( selector: string ) => {
		const ids = selector.match( /#[\w-]+/g )?.length ?? 0;
		const classes = ( selector.match( /\.[\w-]+|\[[^\]]+\]|:(?!:)[\w-]+/g ) ?? [] ).length;
		const elements = ( selector.match( /(^|[\s>+~(])[a-z][\w-]*|::[\w-]+/gi ) ?? [] ).length;
		return [ ids, classes, elements ] as const;
	};

	const css = {
		sheets: 0,
		unreadableSheets: 0,
		rules: 0,
		selectors: 0,
		customProperties: 0,
		layers: 0,
		unusedRules: 0,
		unusedBytes: 0,
		unusedSample: [] as string[],
		maxSpecificity: "0,0,0",
		maxSpecificitySelector: "",
		averageSpecificity: 0
	};
	const customNames = new Set<string>();
	let checks = 0;
	let specificityTotal = 0;
	let bestScore = -1;
	const isUsed = ( selector: string ) => {
		if ( checks >= maxSelectorChecks ) return true;
		checks++;
		try {
			return document.querySelector( selector.replace( stateParts, "" ).trim() || "*" )
				!== null;
		} catch {
			return true;
		}
	};
	const walk = ( rules: CSSRuleList ) => {
		for ( const rule of rules ) {
			if ( rule instanceof CSSImportRule ) {
				if ( rule.styleSheet ) walkSheet( rule.styleSheet );
				continue;
			}
			if ( rule instanceof CSSLayerBlockRule ) css.layers++;
			if ( rule instanceof CSSStyleRule ) {
				css.rules++;
				const selectors = splitSelectors( rule.selectorText );
				css.selectors += selectors.length;
				for ( const selector of selectors ) {
					const [ ids, classes, elements ] = specificityOf( selector );
					const score = ids * 10000 + classes * 100 + elements;
					specificityTotal += score;
					if ( score > bestScore ) {
						bestScore = score;
						css.maxSpecificity = `${ids},${classes},${elements}`;
						css.maxSpecificitySelector = selector;
					}
				}
				for ( const property of rule.style ) {
					if ( property.startsWith( "--" ) ) customNames.add( property );
				}
				if ( !selectors.some( isUsed ) ) {
					css.unusedRules++;
					css.unusedBytes += rule.cssText.length;
					if ( css.unusedSample.length < maxSample ) {
						css.unusedSample.push( rule.cssText.slice( 0, 160 ) );
					}
				}
			}
			if ( "cssRules" in rule && rule.cssRules instanceof CSSRuleList ) walk( rule.cssRules );
		}
	};
	const walkSheet = ( sheet: CSSStyleSheet ) => {
		css.sheets++;
		try {
			walk( sheet.cssRules );
		} catch {
			css.unreadableSheets++;
		}
	};
	const isOwnStyle = ( sheet: CSSStyleSheet ) =>
		sheet.ownerNode instanceof HTMLStyleElement
		&& sheet.ownerNode.id.startsWith( ownStylePrefix );
	for ( const sheet of [ ...document.styleSheets, ...document.adoptedStyleSheets ] ) {
		if ( !isOwnStyle( sheet ) ) walkSheet( sheet );
	}
	css.customProperties = customNames.size;
	css.averageSpecificity = css.selectors > 0 ? specificityTotal / css.selectors / 100 : 0;

	type WasmRecord = {
		bytes: number;
		compileMs: number;
		instantiateMs: number;
		imports: number;
		exports: number;
		memoryPages: number[];
		at: number;
	};
	const wasm =
		( ( Reflect.get( window, Symbol.for( "styleTools.wasmRecords" ) ) as
			| WasmRecord[]
			| undefined ) ?? [] )
			.filter( ( record ) => record.at >= session.start );

	return {
		url: location.href,
		title: document.title,
		session: {
			duration,
			layoutShift: countedShifts.reduce( ( total, shift ) => total + shift.value, 0 ),
			shifts: countedShifts.slice( 0, 20 ).map( ( shift ) => ( {
				value: shift.value,
				sources: ( shift.sources ?? [] ).map( ( source ) => nameOf( source.node ) ).filter(
					Boolean
				)
			} ) ),
			resources: resources.length,
			transferBytes: ( resources as PerformanceResourceTiming[] ).reduce(
				( total, entry ) => total + entry.transferSize,
				0
			)
		},
		javascript: {
			longFrames,
			totalBlocking: longFrames.reduce( ( total, frame ) => total + frame.blocking, 0 ),
			interactionToNextPaint: slowest?.duration ?? null,
			interactionTarget: nameOf( slowest?.target ),
			scriptTime: [ ...timeBySource ]
				.map( ( [ source, duration ] ) => ( { source, duration } ) )
				.sort( ( first, second ) => second.duration - first.duration ),
			userTiming: marks.slice( 0, 100 ).map( ( entry ) => ( {
				name: entry.name,
				kind: entry.entryType,
				start: entry.startTime - session.start,
				duration: entry.duration
			} ) )
		},
		wasm: wasm.map( ( { at: _at, ...record } ) => ( {
			...record,
			memoryPages: [ ...record.memoryPages ]
		} ) ),
		css
	};
};

const frameEveryMs = 1000;
const maxFilmstripFrames = 60;
const filmstripWidth = 320;

type Running = {
	windowId: number;
	startedAt: number;
	filmstrip: ProfileData["visuals"]["filmstrip"];
	timer: ReturnType<typeof setInterval>;
};

const running = new Map<number, Running>();

const screenshotOf = async ( windowId: number, width: number ) => {
	try {
		return await runOnEngineHost( "shrinkImage", {
			image: await captureTab( windowId, { format: "jpeg", quality: 60 } ),
			width,
			quality: 0.6
		} );
	} catch {
		return null;
	}
};

export const startProfile = async ( tabId: number ) => {
	const { windowId } = await chrome.tabs.get( tabId );
	await chrome.scripting.executeScript( {
		target: { tabId, frameIds: [ 0 ] },
		world: "MAIN",
		args: [ sessionKey, timeScaleEventName ],
		func: startSession
	} );
	const previous = running.get( tabId );
	if ( previous ) clearInterval( previous.timer );
	const session: Running = {
		windowId,
		startedAt: Date.now(),
		filmstrip: [],
		timer: setInterval( () => {
			if ( session.filmstrip.length >= maxFilmstripFrames ) return;
			void screenshotOf( windowId, filmstripWidth ).then( ( image ) => {
				if ( image ) {
					session.filmstrip.push( { at: Date.now() - session.startedAt, image } );
				}
			} );
		}, frameEveryMs )
	};
	running.set( tabId, session );
	return true;
};

export const stopProfile = async ( tabId: number, label: string ): Promise<ProfileData | null> => {
	const session = running.get( tabId );
	running.delete( tabId );
	if ( session ) clearInterval( session.timer );
	const final = session ? await screenshotOf( session.windowId, 1280 ) : null;
	const [ result ] = await chrome.scripting.executeScript( {
		target: { tabId, frameIds: [ 0 ] },
		world: "MAIN",
		args: [ sessionKey, timeScaleEventName, ownStyleIdPrefix ],
		func: collectSession
	} );
	const collected = result?.result as Collected | null | undefined;
	if ( !collected ) return null;
	return {
		...collected,
		label,
		createdAt: Date.now(),
		visuals: { filmstrip: session?.filmstrip ?? [], final }
	};
};

export const forgetProfile = ( tabId: number ) => {
	const session = running.get( tabId );
	if ( session ) clearInterval( session.timer );
	running.delete( tabId );
};
