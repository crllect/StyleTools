import type { EngineCall, EngineJobName, EngineReply, EngineRequestOf, EngineResponseOf } from "../shared/engineJobs";
import { engineScript } from "../shared/engineJobs";

type Pending = { resolve: ( result: unknown ) => void; reject: ( error: Error ) => void };

export type EngineClient = {
	run: <Name extends EngineJobName>(
		job: Name,
		request: EngineRequestOf<Name>
	) => Promise<EngineResponseOf<Name>>;
};

export const createEngineClient = (): EngineClient => {
	const pending = new Map<number, Pending>();
	let worker: Worker | null = null;
	let nextId = 0;

	const failAll = ( reason: string ) => {
		worker?.terminate();
		worker = null;
		for ( const { reject } of pending.values() ) reject( new Error( reason ) );
		pending.clear();
	};

	const settle = ( reply: EngineReply ) => {
		const waiting = pending.get( reply.id );
		if ( !waiting ) return;
		pending.delete( reply.id );
		if ( "error" in reply ) waiting.reject( new Error( reply.error ) );
		else waiting.resolve( reply.result );
	};

	const spawn = () => {
		const spawned = new Worker( chrome.runtime.getURL( engineScript ) );
		spawned.addEventListener(
			"message",
			( { data }: MessageEvent<EngineReply> ) => settle( data )
		);
		spawned.addEventListener( "error", ( event ) => {
			event.preventDefault();
			failAll( event.message || "The engine worker failed" );
		} );
		spawned.addEventListener(
			"messageerror",
			() => failAll( "The engine worker sent bad data" )
		);
		return spawned;
	};

	const run = <Name extends EngineJobName>( job: Name, request: EngineRequestOf<Name> ) =>
		new Promise<EngineResponseOf<Name>>( ( resolve, reject ) => {
			const id = nextId++;
			pending.set( id, {
				resolve: ( result ) => resolve( result as EngineResponseOf<Name> ),
				reject
			} );
			( worker ??= spawn() ).postMessage( { id, job, request } as EngineCall );
		} );

	return { run };
};

let sharedEngine: EngineClient | null = null;

export const pageEngine = () => sharedEngine ??= createEngineClient();

export const runEngineJob = <Name extends EngineJobName>(
	job: Name,
	request: EngineRequestOf<Name>
): Promise<EngineResponseOf<Name> | null> => pageEngine().run( job, request ).catch( () => null );
