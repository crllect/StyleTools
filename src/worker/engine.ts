import type { EngineCall, EngineJobName, EngineReply, EngineRequestOf, EngineResponseOf } from "../shared/engineJobs";
import { errorText } from "../shared/engineJobs";
import { isRecord } from "../shared/persistenceProtocol";
import { clusterColors, describeColors, measureContrast } from "./color";
import { comparePixels } from "./difference";
import { shrinkImage } from "./images";
import { findPixelEdges } from "./pixels";

type JobRunners = {
	[Name in EngineJobName]: ( request: EngineRequestOf<Name> ) => Promise<EngineResponseOf<Name>>;
};

const runners: JobRunners = {
	describeColors: ( { colors } ) => describeColors( colors ),
	clusterColors: ( { colors, threshold } ) => clusterColors( colors, threshold ),
	measureContrast: ( { text, background } ) => measureContrast( text, background ),
	pixelEdges: ( { image } ) => findPixelEdges( image ),
	shrinkImage: ( { image, width, quality } ) => shrinkImage( image, width, quality ),
	pixelDiff: ( { before, after } ) => comparePixels( before, after )
};

const run = <Name extends EngineJobName>( job: Name, request: EngineRequestOf<Name> ) =>
	( runners[job] as JobRunners[Name] )( request );

const transfersOf = ( result: unknown ): Transferable[] =>
	isRecord( result )
		? Object.values( result ).filter( ( value ) => value instanceof ImageBitmap )
		: [];

const reply = ( message: EngineReply, transfer: Transferable[] = [] ) =>
	self.postMessage( message, { transfer } );

self.addEventListener( "message", ( { data }: MessageEvent<EngineCall> ) => {
	run( data.job, data.request ).then(
		( result ) => reply( { id: data.id, result }, transfersOf( result ) ),
		( error: unknown ) => reply( { id: data.id, error: errorText( error ) } )
	);
} );
