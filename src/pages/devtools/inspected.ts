import type { HandlerSource } from "../../shared/capture/components";
import type { ElementsPick } from "../../shared/frames/devtools";
import { devtoolsApiKey, elementsPicks, recentPicksExpression } from "../../shared/frames/devtools";
import type { NodeRef } from "../../shared/properties";
import { sendRequest } from "../../shared/protocol";
import { handlersExpression, handlersFrom } from "../app/handlers";

const tabId = () => chrome.devtools.inspectedWindow.tabId;

const evaluate = ( expression: string, frameURL?: string ) =>
	new Promise<unknown>( ( resolve ) => {
		chrome.devtools.inspectedWindow.eval(
			expression,
			{ useContentScriptContext: true, ...( frameURL ? { frameURL } : {} ) },
			( result, exception ) => resolve( exception ? null : result )
		);
	} );

const api = `window.${devtoolsApiKey}`;

const pickExpression = ( force: boolean ) =>
	`${api}?.select( ${recentPicksExpression}, ${force} ) ?? "ignored"`;

const asPick = ( value: unknown ): ElementsPick =>
	elementsPicks.find( ( pick ) => pick === value ) ?? "ignored";

const pickRank: ElementsPick[] = [ "selected", "ours", "ignored", "unchanged" ];

const strongestPick = ( picks: ElementsPick[] ) =>
	pickRank.find( ( pick ) => picks.includes( pick ) ) ?? "ignored";

const frameUrls = async () => await sendRequest( { type: "frameUrls", tabId: tabId() } ) ?? [];

export const pickFromElements = async ( force = false ) => {
	await sendRequest( { type: "expectElementsPick", tabId: tabId() } );
	const urls = await frameUrls();
	const picks = await Promise.all( [
		evaluate( pickExpression( force ) ),
		...urls.map( ( url ) => evaluate( pickExpression( false ), url ) )
	] );
	return strongestPick( picks.map( asPick ) );
};

export const restoreElementsSelection = () =>
	evaluate( `inspect( ${api}?.selected() ?? document.body )` );

export const mayEvaluate = async ( id: number ) =>
	await sendRequest( { type: "devtoolsMayEvaluate", tabId: id } ) === true;

export const selectFromElements = async ( force = false ) => {
	if ( !await mayEvaluate( tabId() ) ) return "ignored";
	const pick = await pickFromElements( force );
	if ( pick === "ours" ) await restoreElementsSelection();
	return pick;
};

export const inspectedPageUrl = () =>
	new Promise<string | null>( ( resolve ) => {
		chrome.devtools.inspectedWindow.eval( "location.href", ( result, exception ) =>
			resolve( !exception && typeof result === "string" ? result : null ) );
	} );

const revealExpression = ( element: string ) =>
	`( ( element ) => element ? ( inspect( element ), true ) : false )( ${element} )`;

const revealInFrame = async ( frame: string, id: number ) => {
	const url = await sendRequest( { type: "frameUrl", tabId: tabId(), token: frame } );
	const inOwnFrame = url
		? await evaluate(
			revealExpression(
				`window.styleToolsBootstrap?.token === ${
					JSON.stringify( frame )
				} ? ${api}?.elementOf( ${id} ) ?? null : null`
			),
			url
		)
		: false;
	return inOwnFrame === true
		|| await evaluate(
				revealExpression(
					`${api}?.nodeInFrame( ${JSON.stringify( frame )}, ${id} ) ?? null`
				)
			) === true;
};

export const revealInElements = async ( { frame, id }: NodeRef ) => {
	if ( !await mayEvaluate( tabId() ) ) return false;
	return frame === null
		? await evaluate( revealExpression( `${api}?.selected() ?? null` ) ) === true
		: await revealInFrame( frame, id );
};

const evaluateInPage = ( expression: string, frameURL?: string ) =>
	new Promise<unknown>( ( resolve ) => {
		chrome.devtools.inspectedWindow.eval(
			expression,
			frameURL ? { frameURL } : {},
			( result, exception ) => resolve( exception ? null : result )
		);
	} );

const markExpression = `window.${devtoolsApiKey}?.markCaptured() ?? null`;

const unmarkExpression = `window.${devtoolsApiKey}?.unmarkCaptured()`;

export const capturedHandlers = async (): Promise<HandlerSource[]> => {
	if ( !await mayEvaluate( tabId() ) ) return [];
	const urls = await frameUrls();
	const marks = await Promise.all(
		[ undefined, ...urls ].map( async ( frameURL ) => {
			const token = await evaluate( markExpression, frameURL );
			return typeof token === "string" ? { frameURL, token } : null;
		} )
	);
	const marked = marks.flatMap( ( mark ) => ( mark ? [ mark ] : [] ) );
	if ( marked.length === 0 ) return [];
	try {
		const collected = await Promise.all(
			marked.map( async ( { frameURL, token } ) =>
				handlersFrom( await evaluateInPage( handlersExpression( token ), frameURL ) )
			)
		);
		return collected.flat();
	} finally {
		await Promise.all(
			marked.map( ( { frameURL } ) => evaluate( unmarkExpression, frameURL ) )
		);
	}
};
