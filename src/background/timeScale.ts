import type { MotionState, TimeScaleCommand } from "../shared/motion/timeScaleProtocol";
import { timeScaleEventName } from "../shared/motion/timeScaleProtocol";
import { runsScripts } from "./scriptableFrames";

const timeScaleScriptFile = "mainWorld/timeScale.js";
const openShadowRootsScriptFile = "mainWorld/openShadowRoots.js";

const installTimeoutMs = 500;

const installNow = async ( tabId: number, frameId: number ) => {
	const runs = await runsScripts( tabId, frameId );
	if ( runs !== true ) return runs === false;
	await chrome.scripting.executeScript( {
		target: { tabId, frameIds: [ frameId ] },
		world: "MAIN",
		injectImmediately: true,
		files: [ timeScaleScriptFile ]
	} );
	return true;
};

export const installTimeScale = ( tabId: number, frameId: number ) =>
	new Promise<boolean>( ( resolve ) => {
		const timer = setTimeout( () => resolve( false ), installTimeoutMs );
		const settle = ( installed: boolean ) => {
			clearTimeout( timer );
			resolve( installed );
		};
		installNow( tabId, frameId ).then( settle, () => settle( false ) );
	} );

const sendCommands = ( tabId: number, commands: TimeScaleCommand[] ) =>
	chrome.scripting.executeScript( {
		target: { tabId },
		world: "MAIN",
		injectImmediately: true,
		args: [ timeScaleEventName, commands.map( ( command ) => JSON.stringify( command ) ) ],
		func: ( eventName: string, details: string[] ) => {
			for ( const detail of details ) {
				document.dispatchEvent( new CustomEvent( eventName, { detail } ) );
			}
		}
	} );

export const applyMotionState = ( tabId: number, { rate, scaleDates }: MotionState ) =>
	sendCommands( tabId, [ { kind: "scaleDates", enabled: scaleDates }, { kind: "rate", rate } ] );

export const installShadowRootOpening = async ( tabId: number ) => {
	await chrome.scripting.executeScript( {
		target: { tabId },
		world: "MAIN",
		injectImmediately: true,
		files: [ openShadowRootsScriptFile ]
	} );
	return true;
};
