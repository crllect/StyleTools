import { readPrematureInjection } from "../shared/prematureInjection";
import { injectIntoOpenTab, injectNewFramesOnce } from "./access";
import { markStartedFromDevtools } from "./devtoolsSessions";
import { setLayerError } from "./tabs";

type PendingTopFrame = { promise: Promise<void>; resolve: () => void };

const contentScriptFile = "content.js";
const maxReasonLength = 300;
const topFrameTimeoutMs = 2000;
const pendingTopFrames = new Map<number, PendingTopFrame>();
const tabQueues = new Map<number, Promise<unknown>>();

export const runExclusive = <Result>( tabId: number, task: () => Promise<Result> ) => {
	const next = ( tabQueues.get( tabId ) ?? Promise.resolve() ).catch( () => undefined ).then(
		task
	);
	tabQueues.set( tabId, next );
	void next
		.finally( () => {
			if ( tabQueues.get( tabId ) === next ) tabQueues.delete( tabId );
		} )
		.catch( () => undefined );
	return next;
};

export const topFrameHandled = ( tabId: number ) => {
	pendingTopFrames.get( tabId )?.resolve();
	pendingTopFrames.delete( tabId );
};

export const expectTopFrame = ( tabId: number ) => {
	const existing = pendingTopFrames.get( tabId );
	if ( existing ) return existing.promise;
	let resolve = () => {};
	const promise = new Promise<void>( ( done ) => {
		const timer = setTimeout( done, topFrameTimeoutMs );
		resolve = () => {
			clearTimeout( timer );
			done();
		};
	} );
	pendingTopFrames.set( tabId, { promise, resolve } );
	void promise.then( () => {
		if ( pendingTopFrames.get( tabId )?.promise === promise ) pendingTopFrames.delete( tabId );
	} );
	return promise;
};

export const whenTopFrameHandled = async ( tabId: number ) => {
	await pendingTopFrames.get( tabId )?.promise;
};

export const injectAndAwaitTopFrame = async ( tabId: number ) => {
	const handled = expectTopFrame( tabId );
	if ( !await injectIntoOpenTab( tabId ) ) topFrameHandled( tabId );
	await handled;
	return true;
};

const hasBootstrap = async ( tabId: number ) => {
	const [ result ] = await chrome
		.scripting
		.executeScript( {
			target: { tabId, frameIds: [ 0 ] },
			func: () => window.styleToolsBootstrap !== undefined
		} )
		.catch( () => [] );
	return result?.result === true;
};

const prepareTab = async ( tabId: number ) => {
	if ( await hasBootstrap( tabId ) ) await injectNewFramesOnce( tabId );
	else await injectAndAwaitTopFrame( tabId );
};

const showExisting = async ( tabId: number ) => {
	const [ result ] = await chrome.scripting.executeScript( {
		target: { tabId, frameIds: [ 0 ] },
		func: () => {
			if ( !window.styleTools ) return false;
			window.styleTools.show();
			return true;
		}
	} );
	return result?.result === true;
};

const reasonOf = ( error: unknown ) =>
	( error instanceof Error ? error.message : String( error ) ).slice( 0, maxReasonLength );

const injectRuntime = async ( tabId: number ) => {
	try {
		await chrome.scripting.executeScript( {
			target: { tabId, frameIds: [ 0 ] },
			files: [ contentScriptFile ]
		} );
		return true;
	} catch ( error ) {
		await setLayerError( tabId, reasonOf( error ) );
		return false;
	}
};

const startLayer = async ( tabId: number ) => {
	await markStartedFromDevtools( tabId );
	await whenTopFrameHandled( tabId );
	const isOff = !await readPrematureInjection();
	if ( await showExisting( tabId ) ) {
		if ( isOff ) await prepareTab( tabId );
		return true;
	}
	if ( isOff ) await prepareTab( tabId );
	return await showExisting( tabId ) || await injectRuntime( tabId );
};

export const showLayer = ( tabId: number ) =>
	runExclusive( tabId, () =>
		startLayer( tabId ).catch( async ( error: unknown ) => {
			await setLayerError( tabId, reasonOf( error ) ).catch( () => undefined );
			return false;
		} ) );
