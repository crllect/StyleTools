import { shiftBoxModel } from "../core/elements/boxModel";
import type { AnyFrameQuery, FrameCommand } from "../shared/frames/frameQueries";
import { isFrameAnswer } from "../shared/frames/frameQueries";
import type { FrameBoxUpdate, FrameHit, FrameState } from "../shared/frames/frames";
import { idleFrameState, isFrameHitAnswer, isFrameState, needsFrameAgents } from "../shared/frames/frames";
import { isTracedCalls } from "../shared/motion/motionSources";
import { isFrameRecordingPart } from "../shared/motion/recording";
import type { ForwardedKeyPress, FrameRequestOf, FrameRequestType, FrameResponseOf, RuntimeCommand } from "../shared/protocol";
import { forgetFrameIds, frameIdOfToken, rememberFrame, tokenOfFrameId } from "./frameIds";
import { forgetFrameScripts, rememberFrameScripts } from "./scriptableFrames";

const frameAgentFile = "frameAgent.js";
const maxFrameDepth = 16;
const elementsPickWindowMs = 1000;
const frameStateKeyFor = ( tabId: number ) => `frames:${tabId}`;
const expectedPicks = new Map<number, number>();

const sendToTop = ( tabId: number, command: RuntimeCommand ) =>
	chrome.tabs.sendMessage( tabId, command, { frameId: 0 } ).catch( () => null );

const askFrame = async <Type extends FrameRequestType>(
	tabId: number,
	token: string,
	request: FrameRequestOf<Type>
): Promise<FrameResponseOf<Type> | null> => {
	const frameId = await frameIdOfToken( tabId, token );
	try {
		const answer: FrameResponseOf<Type> | undefined = frameId === null
			? await chrome.tabs.sendMessage( tabId, request )
			: await chrome.tabs.sendMessage( tabId, request, { frameId } );
		return answer ?? null;
	} catch {
		return null;
	}
};

export const hitTestInFrames = async (
	tabId: number,
	{ token, x, y }: { token: string; x: number; y: number }
): Promise<FrameHit | null> => {
	const offset = { x: 0, y: 0 };
	const scale = { x: 1, y: 1 };
	const framePath: string[] = [];
	let fallback: FrameHit | null = null;
	let request = { token, x, y };
	for ( let depth = 0; depth < maxFrameDepth; depth++ ) {
		const answer: unknown = await askFrame( tabId, request.token, {
			type: "frame:hitTest",
			...request
		} );
		if ( !isFrameHitAnswer( answer ) ) break;
		const found = answer.kind === "element" ? answer.hit : answer.element;
		fallback = {
			...found,
			box: shiftBoxModel( found.box, offset, scale ),
			framePath: [ ...framePath, ...found.framePath ]
		};
		if ( answer.kind === "element" ) return fallback;
		framePath.push( ...found.framePath );
		offset.x += answer.offset.x * scale.x;
		offset.y += answer.offset.y * scale.y;
		scale.x *= answer.scale.x;
		scale.y *= answer.scale.y;
		request = {
			token: answer.token,
			x: ( request.x - answer.offset.x ) / ( answer.scale.x || 1 ),
			y: ( request.y - answer.offset.y ) / ( answer.scale.y || 1 )
		};
	}
	return fallback;
};

export const queryFrame = async ( tabId: number, token: string, query: AnyFrameQuery ) => {
	const answer = await askFrame( tabId, token, { type: "frame:query", token, query } );
	return isFrameAnswer( query.kind, token, answer ) ? answer : null;
};

export const commandFrames = async ( tabId: number, command: FrameCommand ) => {
	await chrome
		.tabs
		.sendMessage(
			tabId,
			{ type: "frame:command", command } satisfies FrameRequestOf<"frame:command">
		)
		.catch( () => null );
	return true;
};

export const snapTargetsInFrame = (
	tabId: number,
	request: FrameRequestOf<"frame:snapTargets">
) => askFrame( tabId, request.token, request );

export const forwardFrameBoxes = async (
	tabId: number,
	frameId: number,
	{ boxes, scroll }: FrameBoxUpdate
) => {
	const token = await tokenOfFrameId( tabId, frameId );
	if ( !token ) return false;
	await sendToTop( tabId, { type: "runtime:frameBoxes", token, boxes, scroll } );
	return true;
};

export const captureInFrame = async (
	tabId: number,
	request: FrameRequestOf<"frame:capture">
) => {
	const answer = await askFrame( tabId, request.token, request );
	return answer && isTracedCalls( answer.calls ) ? answer : null;
};

export const recordingPartInFrame = async ( tabId: number, token: string, part: number ) => {
	const answer: unknown = await askFrame( tabId, token, {
		type: "frame:recordingPart",
		token,
		part
	} );
	return isFrameRecordingPart( answer ) ? answer : null;
};

export const readFrameState = async ( tabId: number ): Promise<FrameState> => {
	const key = frameStateKeyFor( tabId );
	const stored: unknown = ( await chrome.storage.session.get( key ) )[key];
	return isFrameState( stored ) ? stored : idleFrameState;
};

export const setFrameState = async ( tabId: number, state: FrameState ) => {
	const key = frameStateKeyFor( tabId );
	const stored: unknown = ( await chrome.storage.session.get( key ) )[key];
	if ( isFrameState( stored ) && JSON.stringify( stored ) === JSON.stringify( state ) ) {
		return true;
	}
	await chrome.storage.session.set( { [key]: state } );
	void chrome
		.tabs
		.sendMessage(
			tabId,
			{ type: "frame:state", state } satisfies FrameRequestOf<"frame:state">
		)
		.catch( () => null );
	return true;
};

export const forgetFrameState = async ( tabId: number ) => {
	expectedPicks.delete( tabId );
	await Promise.all( [
		chrome.storage.session.remove( frameStateKeyFor( tabId ) ),
		forgetFrameIds( tabId ),
		forgetFrameScripts( tabId )
	] );
};

export const joinFrame = async (
	tabId: number,
	frameId: number,
	{ hasAgent, token, scriptable }: { hasAgent: boolean; token: string; scriptable: boolean }
) => {
	if ( !needsFrameAgents( await readFrameState( tabId ) ) ) return false;
	await rememberFrame( tabId, frameId, token );
	await rememberFrameScripts( tabId, frameId, scriptable );
	if ( !hasAgent ) {
		await chrome
			.scripting
			.executeScript( {
				target: { tabId, frameIds: [ frameId ] },
				files: [ frameAgentFile ]
			} )
			.catch( () => null );
	}
	void sendToTop( tabId, { type: "runtime:frameJoined" } );
	return true;
};

export const forwardKeyToTop = async ( tabId: number, press: ForwardedKeyPress ) => {
	if ( !( await readFrameState( tabId ) ).active ) return false;
	await sendToTop( tabId, { type: "runtime:key", ...press } );
	return true;
};

const runInFrames = async <Result>(
	tabId: number,
	frameIds: number[] | null,
	read: () => Result
) => {
	const target = frameIds ? { tabId, frameIds } : { tabId, allFrames: true };
	const results = await chrome.scripting.executeScript( { target, func: read } ).catch(
		() => []
	);
	return results.map( ( { frameId, result } ) => ( { frameId, result: result as unknown } ) );
};

const isPageUrl = ( value: unknown ): value is string =>
	typeof value === "string" && value.length <= 4000 && /^(https?|file|data|about|blob):/.test(
		value
	);

export const frameUrls = async ( tabId: number ) => {
	const results = await runInFrames( tabId, null, () => location.href );
	return [
		...new Set(
			results.flatMap( ( { frameId, result } ) =>
				frameId !== 0 && isPageUrl( result ) ? [ result ] : []
			)
		)
	];
};

export const frameUrlOfToken = async ( tabId: number, token: string ) => {
	const frameId = await frameIdOfToken( tabId, token );
	if ( frameId === null ) return null;
	const [ found ] = await runInFrames( tabId, [ frameId ], () => location.href );
	return isPageUrl( found?.result ) ? found.result : null;
};

export const expectElementsPick = ( tabId: number ) => {
	expectedPicks.set( tabId, Date.now() );
	return true;
};

export const forwardElementsPick = async ( tabId: number, frameId: number, id: number ) => {
	const expectedAt = expectedPicks.get( tabId ) ?? Number.NEGATIVE_INFINITY;
	if ( Date.now() - expectedAt > elementsPickWindowMs ) return false;
	const token = await tokenOfFrameId( tabId, frameId );
	if ( !token || !( await readFrameState( tabId ) ).active ) return false;
	expectedPicks.delete( tabId );
	await sendToTop( tabId, { type: "runtime:elementsPicked", node: { frame: token, id } } );
	return true;
};
