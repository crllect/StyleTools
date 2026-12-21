import { announceLibraryChange } from "../../library/changes";
import { displayTitleOf } from "../../library/model";
import { addEntry } from "../../library/store";
import { screenHtmlOf } from "../../shared/capture/screens";
import type { RecordingPart } from "../../shared/motion/recording";
import { sendRequest } from "../../shared/protocol";
import { exportTokens } from "../../shared/tokens/tokenExport";
import type { Token } from "../../shared/tokens/tokens";
import { modeLabelOf, pathText } from "../../shared/tokens/tokens";

type Source = { url: string; title: string };

export const sourceOfTab = async ( tabId: number ): Promise<Source> => {
	const tab = await chrome.tabs.get( tabId ).catch( () => null );
	return { url: tab?.url ?? "", title: tab?.title ?? "" };
};

const escapeText = ( text: string ) =>
	text.replaceAll( "&", "&amp;" ).replaceAll( "<", "&lt;" ).replaceAll( ">", "&gt;" );

const hostOf = ( url: string ) => ( URL.canParse( url ) ? new URL( url ).hostname : url );

export const saveScreen = async ( tabId: number, { url, title }: Source ) => {
	const screen = await sendRequest( { type: "captureScreen", tabId } );
	if ( !screen ) return false;
	const pageTitle = displayTitleOf( title );
	const saved = await addEntry( {
		name: `Screen - ${pageTitle || hostOf( url )}`,
		category: "Screen",
		html: screenHtmlOf( screen ),
		css: "",
		size: { width: screen.width, height: screen.height },
		sourceUrl: url,
		sourceTitle: pageTitle,
		component: null,
		screen,
		tokens: null,
		recording: null,
		page: null
	}, null );
	announceLibraryChange();
	return saved;
};

const tokenTableOf = ( tokens: Token[] ) =>
	`<table class="tokens">${
		tokens
			.map( ( token ) =>
				`<tr><td>${
					token.hex
						? `<span style="display:inline-block;width:14px;height:14px;border-radius:3px;background:${token.hex}"></span>`
						: ""
				}</td><td>${escapeText( pathText( token.path ) )}</td><td><code>${
					escapeText( token.resolved )
				}</code></td><td>${
					token
						.modes
						.map( ( mode ) => escapeText( `${modeLabelOf( mode )}: ${mode.value}` ) )
						.join( "<br>" )
				}</td></tr>`
			)
			.join( "" )
	}</table>`;

export const saveTokens = async ( tokens: Token[], { url, title }: Source ) => {
	await addEntry( {
		name: `Tokens - ${displayTitleOf( title ) || hostOf( url )}`,
		category: "Tokens",
		html: tokenTableOf( tokens ),
		css: exportTokens( tokens, "css" ),
		size: { width: 640, height: Math.min( 24 * tokens.length + 24, 640 ) },
		sourceUrl: url,
		sourceTitle: displayTitleOf( title ),
		component: null,
		screen: null,
		tokens,
		recording: null,
		page: null
	}, null );
	announceLibraryChange();
	return true;
};

const recordingTextOf = async ( tabId: number ) => {
	const first = await sendRequest( { type: "recordingPart", tabId, part: 0 } );
	if ( !first ) return null;
	const parts: RecordingPart[] = [ first ];
	for ( let part = 1; part < first.parts; part++ ) {
		const next = await sendRequest( { type: "recordingPart", tabId, part } );
		if ( !next ) return null;
		parts.push( next );
	}
	return { text: parts.map( ( { text } ) => text ).join( "" ), facts: first.facts };
};

export const saveRecording = async ( tabId: number, { url, title }: Source ) => {
	const still = await sendRequest( { type: "captureScreen", tabId } );
	const recording = await recordingTextOf( tabId );
	if ( !recording ) return null;
	const { text, facts } = recording;
	const entry = await addEntry( {
		name: `Recording - ${displayTitleOf( title ) || hostOf( url )}`,
		category: "Recording",
		html: "",
		css: "",
		size: { width: facts.width, height: facts.height },
		sourceUrl: url,
		sourceTitle: displayTitleOf( title ),
		component: null,
		screen: null,
		tokens: null,
		recording: { ...facts, still: still?.image ?? null, data: text },
		page: null
	}, null );
	announceLibraryChange();
	return entry;
};
