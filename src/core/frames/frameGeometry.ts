import type { FrameAnswerOf, FrameQueryOf } from "../../shared/frames/frameQueries";
import type { KnownFrame } from "../../shared/frames/frameTrees";
import type { FrameBox } from "../../shared/frames/frames";
import type { NodeRef } from "../../shared/properties";
import { sendRequest } from "../../shared/protocol";
import { boxModelOf } from "../elements/boxModel";
import { boxQuadsOf, untransformedBoxOf } from "../elements/transforms";
import type { Point, Rect } from "../overlay/geometry";
import type { Affine, PlacedBox } from "./affine";
import { affineFromQuad, applyAffine, compose, invertAffine, mapRectBounds, placeBox, translation } from "./affine";
import type { FramePlacement } from "./frameClient";
import type { FrameElement, RemoteTarget } from "./frames";
import { contentOffsetOf, frameTokenOf } from "./frames";

type AskWatch = (
	token: string,
	query: FrameQueryOf<"watchBoxes">
) => Promise<FrameAnswerOf<"watchBoxes"> | null>;

type GeometryLinks = {
	chainOf: ( token: string ) => Promise<KnownFrame[] | null>;
	outerFrameOf: ( chain: KnownFrame[] ) => FrameElement | null;
	ask: AskWatch;
};

export const contentMatrixOf = ( frame: FrameElement ): Affine => {
	const quads = boxQuadsOf( frame );
	if ( !quads ) {
		const { x, y } = contentOffsetOf( frame );
		return translation( x, y );
	}
	const { content } = untransformedBoxOf( frame ) ?? boxModelOf( frame );
	return affineFromQuad( quads.content, content.width, content.height );
};

export const placementMatrixOf = ( { frame, offset }: FramePlacement ): Affine =>
	compose( contentMatrixOf( frame ), translation( offset.x, offset.y ) );

export const toFramePoint = ( frame: FrameElement, point: Point ): Point | null => {
	const inverse = invertAffine( contentMatrixOf( frame ) );
	return inverse ? applyAffine( inverse, point ) : null;
};

export const fromFrameRect = ( frame: FrameElement, rect: Rect ): Rect =>
	mapRectBounds( contentMatrixOf( frame ), rect );

export const hitInFrame = async ( frame: FrameElement, viewportX: number, viewportY: number ) => {
	const token = frameTokenOf( frame );
	const point = token ? toFramePoint( frame, { x: viewportX, y: viewportY } ) : null;
	if ( !token || !point ) return null;
	const hit = await sendRequest( { type: "frameHitTest", token, x: point.x, y: point.y } );
	if ( !hit ) window.styleToolsBootstrap?.forgetFrame( frame );
	return hit ? { frame, hit } : null;
};

export const remotePlacementOf = ( { frame, hit }: RemoteTarget ): PlacedBox =>
	placeBox( contentMatrixOf( frame ), hit.box, null );

export const createRemoteHover = ( onChange: ( target: RemoteTarget | null ) => void ) => {
	let pending: { frame: FrameElement; x: number; y: number } | null = null;
	let inFlight = false;

	const resolveNext = async () => {
		if ( inFlight || !pending ) return;
		inFlight = true;
		const { frame, x, y } = pending;
		pending = null;
		onChange( await hitInFrame( frame, x, y ) );
		inFlight = false;
		void resolveNext();
	};

	return {
		track: ( frame: FrameElement, x: number, y: number ) => {
			pending = { frame, x, y };
			void resolveNext();
		},
		clear: () => {
			pending = null;
			onChange( null );
		}
	};
};

const idsKey = ( ids: number[] ) => ids.join( "," );

export const createFrameGeometry = ( { chainOf, outerFrameOf, ask }: GeometryLinks ) => {
	const watches = new Map<string, NodeRef>();
	const chains = new Map<string, KnownFrame[]>();
	const boxes = new Map<string, Map<number, FrameBox>>();
	const sent = new Map<string, string>();
	const listeners = new Set<() => void>();

	const notify = () => listeners.forEach( ( listener ) => listener() );

	const wantedIds = () => {
		const wanted = new Map<string, Set<number>>();
		const want = ( token: string, id: number ) => {
			const ids = wanted.get( token ) ?? new Set<number>();
			ids.add( id );
			wanted.set( token, ids );
		};
		for ( const { frame, id } of watches.values() ) {
			const chain = frame ? chains.get( frame ) : undefined;
			if ( !frame || !chain ) continue;
			want( frame, id );
			for ( const link of chain ) {
				if ( link.parent ) want( link.parent, link.id );
			}
		}
		return wanted;
	};

	const receive = ( token: string, update: FrameBox[] ) => {
		if ( !sent.has( token ) ) return;
		boxes.set( token, new Map( update.map( ( box ) => [ box.id, box ] ) ) );
		notify();
	};

	const syncWatches = () => {
		const wanted = wantedIds();
		const tokens = new Set( [ ...wanted.keys(), ...sent.keys() ] );
		for ( const token of tokens ) {
			const ids = [ ...wanted.get( token ) ?? [] ].sort( ( first, second ) =>
				first - second
			);
			const key = idsKey( ids );
			if ( sent.get( token ) === key ) continue;
			if ( ids.length === 0 ) {
				sent.delete( token );
				boxes.delete( token );
			} else sent.set( token, key );
			void ask( token, { kind: "watchBoxes", ids } ).then( ( answer ) => {
				if ( answer && sent.get( token ) === key ) receive( token, answer );
			} );
		}
	};

	const watch = ( key: string, node: NodeRef | null ) => {
		const frame = node?.frame ?? null;
		if ( !node || frame === null ) {
			if ( watches.delete( key ) ) syncWatches();
			return;
		}
		watches.set( key, node );
		void chainOf( frame ).then( ( chain ) => {
			if ( watches.get( key ) !== node ) return;
			if ( chain ) chains.set( frame, chain );
			syncWatches();
		} );
	};

	const matrixOf = ( chain: KnownFrame[] ): Affine | null => {
		const outer = outerFrameOf( chain );
		if ( !outer?.isConnected ) return null;
		let matrix = contentMatrixOf( outer );
		for ( const link of chain.slice( 1 ) ) {
			const content = link.parent ? boxes.get( link.parent )?.get( link.id )?.content : null;
			if ( !content ) return null;
			matrix = compose( matrix, content );
		}
		return matrix;
	};

	const placedOf = ( { frame, id }: NodeRef ): PlacedBox | null => {
		const chain = frame ? chains.get( frame ) : undefined;
		const target = frame ? boxes.get( frame )?.get( id ) : undefined;
		const matrix = chain && target ? matrixOf( chain ) : null;
		return matrix && target ? placeBox( matrix, target.box, target.quads ) : null;
	};

	const clear = () => {
		watches.clear();
		syncWatches();
		boxes.clear();
	};

	return {
		watch,
		placedOf,
		receive,
		clear,
		onChange: ( listener: () => void ) => {
			listeners.add( listener );
			return () => void listeners.delete( listener );
		}
	};
};
