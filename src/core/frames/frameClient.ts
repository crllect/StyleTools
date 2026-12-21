import type { AnyFrameQuery, FrameAnswerOf, FrameChild, FrameCommand, FrameQueryKind, FrameQueryOf, TreeAnswer } from "../../shared/frames/frameQueries";
import type { KnownFrame } from "../../shared/frames/frameTrees";
import { chainIn, joinFrameLevels, singleEntryList } from "../../shared/frames/frameTrees";
import { maxFrameDepth } from "../../shared/frames/frames";
import type { ElementTree, NodeRef, TreeLevel, TreeList } from "../../shared/properties";
import { sendRequest } from "../../shared/protocol";
import type { TreeReader } from "../elements/elementExtras";
import type { Point } from "../overlay/geometry";
import { deepSelectorFor, shortNameOf } from "../selectors/selector";
import { createFrameGeometry } from "./frameGeometry";
import type { FrameElement } from "./frames";
import { frameTokenOf, isFrameElement } from "./frames";
import { allElements } from "./shadowRoots";

export type FrameClient = ReturnType<typeof createFrameClient>;

const defaultFrameLimit = 64;
const childrenTimeoutMs = 1000;

export const withTimeout = <Value>( promise: Promise<Value>, timeoutMs: number ) =>
	new Promise<Value | null>( ( resolve ) => {
		const timer = setTimeout( () => resolve( null ), timeoutMs );
		void promise.then(
			( value ) => {
				clearTimeout( timer );
				resolve( value );
			},
			() => {
				clearTimeout( timer );
				resolve( null );
			}
		);
	} );

export const askFrame = async <Kind extends FrameQueryKind>(
	token: string,
	query: FrameQueryOf<Kind> & AnyFrameQuery
) => {
	const answer: unknown = await sendRequest( { type: "frameQuery", token, query } );
	return answer as FrameAnswerOf<Kind> | null;
};

export const commandFrames = ( command: FrameCommand ) =>
	void sendRequest( { type: "frameCommand", command } );

const addPoints = ( first: Point, second: Point ) => ( {
	x: first.x + second.x,
	y: first.y + second.y
} );

export type FramePlacement = { frame: FrameElement; offset: Point };

export const createFrameClient = ( tree: TreeReader ) => {
	let known: KnownFrame[] = [];
	let pathsByToken = new Map<string, string[]>();

	const topChildren = (): FrameChild[] =>
		allElements().filter( isFrameElement ).flatMap( ( frame ) => {
			const token = frameTokenOf( frame );
			return token
				? [ {
					token,
					id: tree.refOf( frame ).id,
					selector: deepSelectorFor( frame ),
					label: shortNameOf( frame )
				} ]
				: [];
		} );

	const allFrames = async ( limit = defaultFrameLimit ) => {
		const found: KnownFrame[] = [];
		const paths = new Map<string, string[]>();
		let queue: (FrameChild & { parent: string | null; depth: number })[] = topChildren().map(
			( child ) => ( { ...child, parent: null, depth: 1 } )
		);
		while ( queue.length > 0 && found.length < limit ) {
			const batch = queue.slice( 0, limit - found.length );
			const answers = await Promise.all(
				batch.map( ( child ) =>
					withTimeout( askFrame( child.token, { kind: "children" } ), childrenTimeoutMs )
				)
			);
			queue = batch.flatMap( ( child, index ) => {
				const answer = answers[index];
				if ( !answer ) return [];
				const path = [ ...paths.get( child.parent ?? "" ) ?? [], child.label ];
				paths.set( child.token, path );
				found.push( {
					token: child.token,
					id: child.id,
					selector: child.selector,
					label: path.join( " › " ),
					parent: child.parent,
					url: answer.url,
					depth: child.depth
				} );
				return child.depth < maxFrameDepth
					? answer.frames.map( ( frame ) => ( {
						...frame,
						parent: child.token,
						depth: child.depth + 1
					} ) )
					: [];
			} );
		}
		known = found;
		pathsByToken = paths;
		return found;
	};

	const framePathOf = ( token: string ) => pathsByToken.get( token ) ?? [];

	const chainOf = async ( token: string ) =>
		chainIn( known, token ) ?? chainIn( await allFrames(), token );

	const outerFrameOf = ( chain: KnownFrame[] ) => {
		const [ outer ] = chain;
		const element = outer ? tree.elementOf( outer.id ) : null;
		return isFrameElement( element ) ? element : null;
	};

	const innerOffsetOf = async ( chain: KnownFrame[] ) => {
		const offsets = await Promise.all(
			chain.slice( 1 ).map( ( link ) =>
				link.parent ? askFrame( link.parent, { kind: "contentOffset", id: link.id } ) : null
			)
		);
		if ( offsets.some( ( offset ) => offset === null ) ) return null;
		return offsets.reduce<Point>(
			( sum, offset ) => ( offset ? addPoints( sum, offset ) : sum ),
			{ x: 0, y: 0 }
		);
	};

	const placementOf = async ( token: string ): Promise<FramePlacement | null> => {
		const chain = await chainOf( token );
		const frame = chain ? outerFrameOf( chain ) : null;
		const offset = chain ? await innerOffsetOf( chain ) : null;
		return frame && offset ? { frame, offset } : null;
	};

	const joinTree = async ( token: string, frameTree: ElementTree ): Promise<ElementTree> => {
		const chain = await chainOf( token );
		const outer = chain ? outerFrameOf( chain ) : null;
		if ( !chain || !outer ) return frameTree;
		const parentLevels = await Promise.all(
			chain.slice( 1 ).map( ( link ) =>
				link.parent ? askFrame( link.parent, { kind: "treeLevels", id: link.id } ) : null
			)
		);
		const segments: (TreeLevel[] | null)[] = [
			tree.treeOf( outer ).levels,
			...parentLevels,
			frameTree.levels
		];
		if ( segments.some( ( levels ) => !levels?.length ) ) return frameTree;
		return {
			selected: frameTree.selected,
			levels: joinFrameLevels(
				segments.flatMap( ( levels ) => ( levels ? [ levels ] : [] ) )
			)
		};
	};

	const localAnswer = ( id: number, start: number, count: number ): TreeAnswer | null => {
		const token = tree.childFrameOf( id );
		if ( token ) return { kind: "frame", token };
		const list = tree.childListOf( id, start, count );
		return list ? { kind: "list", list } : null;
	};

	const childListOf = async (
		{ frame, id }: NodeRef,
		start: number,
		count: number
	): Promise<TreeList | null> => {
		const answer = frame === null
			? localAnswer( id, start, count )
			: await askFrame( frame, { kind: "treeList", id, start, count } );
		if ( answer?.kind !== "frame" ) return answer?.list ?? null;
		const root = await askFrame( answer.token, { kind: "rootEntry" } );
		return root ? singleEntryList( root ) : null;
	};

	const geometry = createFrameGeometry( {
		chainOf,
		outerFrameOf,
		ask: ( token, query ) => askFrame<"watchBoxes">( token, query )
	} );

	return { allFrames, framePathOf, placementOf, joinTree, childListOf, chainOf, geometry };
};
