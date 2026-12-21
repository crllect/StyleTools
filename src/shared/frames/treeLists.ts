import type { TreeList } from "../properties";
import { nodeKeyOf } from "../properties";

export const treeWindowSize = 40;

export const windowStartAround = ( index: number, total: number, size = treeWindowSize ) =>
	Math.max( 0, Math.min( index - Math.floor( size / 2 ), total - size ) );

const endOf = ( list: TreeList ) => list.start + list.entries.length;

const entryAt = ( list: TreeList, index: number ) =>
	index >= list.start && index < endOf( list ) ? list.entries[index - list.start] : undefined;

const agreesWith = ( known: TreeList, next: TreeList ) => {
	for (
		let index = Math.max( known.start, next.start );
		index < Math.min( endOf( known ), endOf( next ) );
		index++
	) {
		const before = entryAt( known, index );
		const after = entryAt( next, index );
		if ( !before || !after || nodeKeyOf( before.node ) !== nodeKeyOf( after.node ) ) {
			return false;
		}
	}
	return true;
};

export const mergeTreeLists = ( known: TreeList | undefined, next: TreeList ): TreeList => {
	if ( !known || known.childCount !== next.childCount ) return next;
	const isApart = next.start > endOf( known ) || known.start > endOf( next );
	if ( isApart || !agreesWith( known, next ) ) return next;
	const start = Math.min( known.start, next.start );
	const end = Math.max( endOf( known ), endOf( next ) );
	const entries = Array
		.from(
			{ length: end - start },
			( _, offset ) => entryAt( next, start + offset ) ?? entryAt( known, start + offset )
		)
		.filter( ( entry ) => entry !== undefined );
	return { entries, start, childCount: next.childCount };
};
