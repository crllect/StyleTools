import type { EngineCall, EngineJobName, EngineReply, EngineRequestOf, EngineResponseOf } from "../../shared/engineJobs";

type Pending = { resolve: ( result: unknown ) => void; reject: ( error: Error ) => void };

type Host = { port: chrome.runtime.Port; isOffscreen: boolean; pending: Map<number, Pending> };

const offscreenPage = "pages/offscreen.html";
const hostWaitMs = 5000;
const offscreenIdleMs = 20_000;
const jobAttempts = 2;
const hostGone = "The engine host closed";
const hosts = new Set<Host>();
const hostWaiters = new Set<() => void>();
let nextId = 0;
let openingHost: Promise<void> | null = null;
let offscreenWork = Promise.resolve();
let idleTimer: ReturnType<typeof setTimeout> | undefined;

const isHostGone = ( error: unknown ) => error instanceof Error && error.message === hostGone;

const inOffscreenOrder = ( work: () => Promise<void> ) => {
	const next = offscreenWork.then( work );
	offscreenWork = next.catch( () => undefined );
	return next;
};

const hasOffscreenDocument = async () =>
	( await chrome.runtime.getContexts( {
		contextTypes: [ chrome.runtime.ContextType.OFFSCREEN_DOCUMENT ]
	} ) )
		.length > 0;

const closeOffscreen = async () => {
	if ( await hasOffscreenDocument() ) await chrome.offscreen.closeDocument();
};

const reopenOffscreen = () =>
	inOffscreenOrder( async () => {
		await closeOffscreen();
		await chrome.offscreen.createDocument( {
			url: offscreenPage,
			reasons: [ chrome.offscreen.Reason.WORKERS ],
			justification: "Runs the WASM engines in a worker"
		} );
	} );

const offscreenHost = () => [ ...hosts ].find( ( host ) => host.isOffscreen ) ?? null;

const scheduleOffscreenClose = () => {
	clearTimeout( idleTimer );
	idleTimer = setTimeout( () => {
		if ( offscreenHost()?.pending.size === 0 ) void inOffscreenOrder( closeOffscreen );
	}, offscreenIdleMs );
};

const pickHost = () => {
	const connected = [ ...hosts ];
	return connected.find( ( host ) => !host.isOffscreen ) ?? connected[0] ?? null;
};

const whenHostConnects = () =>
	new Promise<void>( ( resolve, reject ) => {
		const connected = () => {
			clearTimeout( timer );
			hostWaiters.delete( connected );
			resolve();
		};
		const timer = setTimeout( () => {
			hostWaiters.delete( connected );
			reject( new Error( "No engine host connected" ) );
		}, hostWaitMs );
		hostWaiters.add( connected );
	} );

const openHost = async () => {
	await Promise.all( [ whenHostConnects(), reopenOffscreen() ] );
};

const hostForJob = async () => {
	if ( !pickHost() ) {
		await ( openingHost ??= openHost().finally( () => {
			openingHost = null;
		} ) );
	}
	const host = pickHost();
	if ( !host ) throw new Error( "No engine host connected" );
	return host;
};

const send = <Name extends EngineJobName>(
	host: Host,
	job: Name,
	request: EngineRequestOf<Name>
) => new Promise<EngineResponseOf<Name>>( ( resolve, reject ) => {
	const id = nextId++;
	host.pending.set( id, {
		resolve: ( result ) => resolve( result as EngineResponseOf<Name> ),
		reject
	} );
	try {
		host.port.postMessage( { id, job, request } as EngineCall );
	} catch {
		host.pending.delete( id );
		reject( new Error( hostGone ) );
	}
} );

export const runOnEngineHost = async <Name extends EngineJobName>(
	job: Name,
	request: EngineRequestOf<Name>,
	attemptsLeft = jobAttempts
): Promise<EngineResponseOf<Name>> => {
	const host = await hostForJob();
	try {
		return await send( host, job, request );
	} catch ( error ) {
		if ( attemptsLeft > 1 && isHostGone( error ) ) {
			return runOnEngineHost( job, request, attemptsLeft - 1 );
		}
		throw error;
	} finally {
		if ( host.isOffscreen ) scheduleOffscreenClose();
	}
};

const settle = ( host: Host, reply: EngineReply ) => {
	const waiting = host.pending.get( reply.id );
	if ( !waiting ) return;
	host.pending.delete( reply.id );
	if ( "error" in reply ) waiting.reject( new Error( reply.error ) );
	else waiting.resolve( reply.result );
};

export const acceptEngineHost = ( port: chrome.runtime.Port ) => {
	const host: Host = {
		port,
		isOffscreen: port.sender?.url === chrome.runtime.getURL( offscreenPage ),
		pending: new Map()
	};
	hosts.add( host );
	port.onMessage.addListener( ( reply: EngineReply ) => settle( host, reply ) );
	port.onDisconnect.addListener( () => {
		hosts.delete( host );
		for ( const { reject } of host.pending.values() ) reject( new Error( hostGone ) );
		host.pending.clear();
	} );
	for ( const connected of [ ...hostWaiters ] ) connected();
	if ( offscreenHost() ) scheduleOffscreenClose();
};
