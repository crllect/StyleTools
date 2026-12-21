import type { MotionSource, SourceFrame, TracedCall } from "../../../shared/motion/motionSources";
import { sendRequest } from "../../../shared/protocol";

export type SourceMap = {
	sources: string[];
	sourcesContent?: (string | null)[];
	sourceRoot?: string;
	mappings: string;
};

type Mapped = { sourceIndex: number; line: number; column: number };

const maxSources = 4;
const maxFrames = 6;
const contextLines = 6;
const minifiedLineLength = 300;
const minifiedWindow = 240;
const stackLine = /^\s*at (?:(?:async |new )?(.+?) \()?(.+?):(\d+):(\d+)\)?$/;
const mapComment = /\/[/*][#@]\s*sourceMappingURL=([^\s*]+)/g;
const base64Digits = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

const framesOf = ( stack: string ): SourceFrame[] =>
	stack
		.split( "\n" )
		.flatMap( ( line ) => {
			const match = stackLine.exec( line );
			if ( !match ) return [];
			const [ , functionName = "", url = "", row = "0", column = "0" ] = match;
			if ( !/^https?:\/\//.test( url ) ) return [];
			return [ {
				functionName,
				url,
				line: Number( row ),
				column: Number( column ),
				original: null
			} ];
		} )
		.slice( 0, maxFrames );

const decodedSegment = ( segment: string ) => {
	const values: number[] = [];
	let value = 0;
	let shift = 0;
	for ( const character of segment ) {
		const digit = base64Digits.indexOf( character );
		value += ( digit & 31 ) << shift;
		if ( digit & 32 ) {
			shift += 5;
			continue;
		}
		values.push( value & 1 ? -( value >> 1 ) : value >> 1 );
		value = 0;
		shift = 0;
	}
	return values;
};

export const mappedPosition = ( map: SourceMap, line: number, column: number ): Mapped | null => {
	const lines = map.mappings.split( ";" );
	let sourceIndex = 0;
	let sourceLine = 0;
	let sourceColumn = 0;
	let best: Mapped | null = null;
	for ( const [ index, text ] of lines.slice( 0, line ).entries() ) {
		let generatedColumn = 0;
		for ( const segment of text.split( "," ) ) {
			if ( !segment ) continue;
			const [ columnDelta = 0, sourceDelta, lineDelta, sourceColumnDelta ] = decodedSegment(
				segment
			);
			generatedColumn += columnDelta;
			if ( sourceDelta === undefined ) continue;
			sourceIndex += sourceDelta;
			sourceLine += lineDelta ?? 0;
			sourceColumn += sourceColumnDelta ?? 0;
			if ( index === line - 1 && generatedColumn <= column - 1 ) {
				best = { sourceIndex, line: sourceLine, column: sourceColumn };
			}
		}
	}
	return best;
};

const fetchText = ( url: string ) => sendRequest( { type: "fetchSource", url } );

const sourceMapOf = async ( url: string, script: string ): Promise<SourceMap | null> => {
	const reference = [ ...script.matchAll( mapComment ) ].at( -1 )?.[1];
	if ( !reference ) return null;
	try {
		const inline = reference.slice( reference.indexOf( "," ) + 1 );
		const text = reference.startsWith( "data:" )
			? reference.includes( ";base64," ) ? atob( inline ) : decodeURIComponent( inline )
			: await fetchText( new URL( reference, url ).href );
		const map: unknown = text ? JSON.parse( text ) : null;
		return map && typeof map === "object" && "mappings" in map ? map as SourceMap : null;
	} catch {
		return null;
	}
};

const snippetOf = ( file: string, text: string, line: number, column: number ) => {
	const lines = text.split( "\n" );
	const focus = lines[line - 1] ?? "";
	if ( focus.length > minifiedLineLength ) {
		const start = Math.max( 0, column - 1 - minifiedWindow );
		return {
			file,
			firstLine: line,
			focusLine: line,
			text: focus.slice( start, column - 1 + minifiedWindow )
		};
	}
	const first = Math.max( 1, line - contextLines );
	return {
		file,
		firstLine: first,
		focusLine: line,
		text: lines.slice( first - 1, line + contextLines ).join( "\n" )
	};
};

export const motionSourcesOf = async ( calls: TracedCall[] ): Promise<MotionSource[]> => {
	const scripts = new Map<string, Promise<{ text: string; map: SourceMap | null } | null>>();
	const scriptOf = ( url: string ) => {
		const known = scripts.get( url );
		if ( known ) return known;
		const loading = fetchText( url ).then( async ( text ) =>
			text ? { text, map: await sourceMapOf( url, text ) } : null
		);
		scripts.set( url, loading );
		return loading;
	};
	const ranked = [ ...calls ].sort( ( a, b ) => b.count - a.count ).slice( 0, maxSources );
	return Promise.all( ranked.map( async ( call ): Promise<MotionSource> => {
		const frames = await Promise.all(
			framesOf( call.stack ).map( async ( frame ) => {
				const script = await scriptOf( frame.url );
				const mapped = script?.map
					? mappedPosition( script.map, frame.line, frame.column )
					: null;
				const source = mapped ? script?.map?.sources[mapped.sourceIndex] : undefined;
				return {
					...frame,
					original: mapped && source
						? { source, line: mapped.line + 1, column: mapped.column + 1 }
						: null
				};
			} )
		);
		const own = frames
			.find( ( frame ) =>
				frame.original && !frame.original.source.includes( "node_modules" )
			) ?? frames[0];
		const script = own ? await scriptOf( own.url ) : null;
		const original = own?.original;
		const originalText = original && script?.map
			? script.map.sourcesContent?.[script.map.sources.indexOf( original.source )]
			: null;
		const snippet = own && original && originalText
			? snippetOf( original.source, originalText, original.line, original.column )
			: own && script
			? snippetOf( own.url, script.text, own.line, own.column )
			: null;
		return { kinds: call.kind.split( ", " ), count: call.count, frames, snippet };
	} ) );
};
