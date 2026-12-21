import type { TreeEntry, TreeLevel, TreeList } from "../properties";
import type { FrameChild } from "./frameQueries";
import { maxFrameDepth } from "./frames";

export type KnownFrame = FrameChild & {
	parent: string | null;
	url: string;
	label: string;
	depth: number;
};

export const singleEntryList = ( entry: TreeEntry ): TreeList => ( {
	entries: [ entry ],
	start: 0,
	childCount: 1
} );

const leadingIntoFrame = ( levels: TreeLevel[], frameRoot: TreeEntry | undefined ) => {
	const last = levels.at( -1 );
	if ( !last || !frameRoot ) return levels;
	return [
		...levels.slice( 0, -1 ),
		{ parent: { ...last.parent, childCount: 1 }, children: singleEntryList( frameRoot ) }
	];
};

export const joinFrameLevels = ( segments: TreeLevel[][] ): TreeLevel[] =>
	segments.flatMap( ( levels, index ) =>
		leadingIntoFrame( levels, segments[index + 1]?.[0]?.parent )
	);

export const chainIn = ( frames: KnownFrame[], token: string ) => {
	const chain: KnownFrame[] = [];
	for (
		let link = frames.find( ( frame ) => frame.token === token );
		link && chain.length < maxFrameDepth;
		link = frames.find( ( frame ) => frame.token === link?.parent )
	) {
		chain.unshift( link );
		if ( link.parent === null ) return chain;
	}
	return null;
};

export const frameAnchorOf = ( frames: KnownFrame[], token: string ) => {
	const chain = chainIn( frames, token );
	const frame = chain?.at( -1 );
	return chain && frame
		? [ ...chain.map( ( link ) => link.selector ), frame.url ].join( " " )
		: null;
};
