import { isRecord } from "../shared/persistenceProtocol";

type SessionHello = { tabId: number; fresh: boolean };

type SessionEvents = { onOpened: ( tabId: number ) => void; onClosed: ( tabId: number ) => void };

const openSessions = new Map<number, number>();

const startedKeyFor = ( tabId: number ) => `devtoolsStarted:${tabId}`;

const isSessionHello = ( message: unknown ): message is SessionHello =>
	isRecord( message )
	&& typeof message.tabId === "number"
	&& Number.isInteger( message.tabId )
	&& typeof message.fresh === "boolean";

export const markStartedFromDevtools = ( tabId: number ) =>
	chrome.storage.session.set( { [startedKeyFor( tabId )]: true } );

export const forgetStartedFromDevtools = ( tabId: number ) =>
	chrome.storage.session.remove( startedKeyFor( tabId ) );

export const wasStartedFromDevtools = async ( tabId: number ) =>
	( await chrome.storage.session.get( startedKeyFor( tabId ) ) )[startedKeyFor( tabId )] === true;

export const isDevtoolsSessionLive = async ( tabId: number ) =>
	openSessions.has( tabId ) && await wasStartedFromDevtools( tabId );

const open = async ( { tabId, fresh }: SessionHello, events: SessionEvents ) => {
	const isFirst = !openSessions.has( tabId );
	openSessions.set( tabId, ( openSessions.get( tabId ) ?? 0 ) + 1 );
	if ( fresh && isFirst ) await forgetStartedFromDevtools( tabId );
	events.onOpened( tabId );
};

const close = ( tabId: number, events: SessionEvents ) => {
	const remaining = ( openSessions.get( tabId ) ?? 1 ) - 1;
	if ( remaining > 0 ) {
		openSessions.set( tabId, remaining );
		return;
	}
	openSessions.delete( tabId );
	events.onClosed( tabId );
};

export const acceptDevtoolsSession = ( port: chrome.runtime.Port, events: SessionEvents ) => {
	let tabId: number | null = null;
	port.onMessage.addListener( ( message: unknown ) => {
		if ( tabId !== null || !isSessionHello( message ) ) return;
		tabId = message.tabId;
		void open( message, events );
	} );
	port.onDisconnect.addListener( () => {
		if ( tabId !== null ) close( tabId, events );
	} );
};
