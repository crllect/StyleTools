import type { EngineCall, EngineReply } from "../shared/engineJobs";
import { enginePortName, errorText } from "../shared/engineJobs";
import { pageEngine } from "./client";

const reconnectMs = 500;

export const serveEngineJobs = ( { reconnects }: { reconnects: boolean } ) => {
	const connect = () => {
		const port = chrome.runtime.connect( { name: enginePortName } );
		let isOpen = true;
		const reply = ( message: EngineReply ) => {
			if ( isOpen ) port.postMessage( message );
		};
		port.onMessage.addListener( ( { id, job, request }: EngineCall ) => {
			pageEngine().run( job, request ).then(
				( result ) => reply( { id, result } ),
				( error: unknown ) => reply( { id, error: errorText( error ) } )
			);
		} );
		port.onDisconnect.addListener( () => {
			isOpen = false;
			if ( reconnects ) setTimeout( connect, reconnectMs );
		} );
	};
	connect();
};
