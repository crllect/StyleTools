import { mergeTreeLists, treeWindowSize } from "../../../../shared/frames/treeLists";
import type { ElementTree, NodeRef, TreeEntry, TreeList } from "../../../../shared/properties";
import { nodeKeyOf } from "../../../../shared/properties";

export type NodeRow = {
	kind: "node";
	key: string;
	entry: TreeEntry;
	depth: number;
	isOpen: boolean;
	isCurrent: boolean;
	hasChromeBranch: boolean;
};

export type MoreRow = {
	kind: "more";
	key: string;
	parent: NodeRef;
	depth: number;
	count: number;
	start: number;
	keptKey: string | null;
};

export type TreeRow = NodeRow | MoreRow;

export type TreeShape = {
	lists: ReadonlyMap<string, TreeList>;
	open: ReadonlySet<string>;
	root: TreeEntry;
	path: readonly string[];
};

const fullIndentLevels = 10;
const fullIndent = 16;
const deepIndent = 8;
const widestIndent = 240;

export const indentOf = ( depth: number ) =>
	Math.min(
		Math.min( depth, fullIndentLevels ) * fullIndent
			+ Math.max( depth - fullIndentLevels, 0 ) * deepIndent,
		widestIndent
	);

export const pathKeysOf = ( tree: ElementTree ) =>
	tree.levels.map( ( level ) => nodeKeyOf( level.parent.node ) );

export const withLevels = (
	lists: ReadonlyMap<string, TreeList>,
	tree: ElementTree
): Map<string, TreeList> => {
	const merged = new Map( lists );
	for ( const { parent, children } of tree.levels ) {
		const key = nodeKeyOf( parent.node );
		merged.set( key, mergeTreeLists( merged.get( key ), children ) );
	}
	return merged;
};

export const withList = (
	lists: ReadonlyMap<string, TreeList>,
	parent: NodeRef,
	list: TreeList
): Map<string, TreeList> => {
	const key = nodeKeyOf( parent );
	return new Map( lists ).set( key, mergeTreeLists( lists.get( key ), list ) );
};

const moreBefore = (
	parent: NodeRef,
	parentKey: string,
	list: TreeList,
	depth: number
): MoreRow => ( {
	kind: "more",
	key: `${parentKey}:before`,
	parent,
	depth,
	count: list.start,
	start: Math.max( 0, list.start - treeWindowSize ),
	keptKey: list.entries[0] ? nodeKeyOf( list.entries[0].node ) : null
} );

const moreAfter = (
	parent: NodeRef,
	parentKey: string,
	list: TreeList,
	depth: number
): MoreRow => {
	const end = list.start + list.entries.length;
	return {
		kind: "more",
		key: `${parentKey}:after`,
		parent,
		depth,
		count: list.childCount - end,
		start: end,
		keptKey: null
	};
};

export const rowsOf = ( { lists, open, root, path }: TreeShape ): TreeRow[] => {
	const rows: TreeRow[] = [];
	const selectedKey = path[path.length - 1] ?? null;
	const visit = ( entry: TreeEntry, depth: number ) => {
		const key = nodeKeyOf( entry.node );
		const list = lists.get( key );
		const isOpen = open.has( key ) && entry.childCount > 0;
		rows.push( {
			kind: "node",
			key,
			entry,
			depth,
			isOpen,
			isCurrent: key === selectedKey,
			hasChromeBranch: false
		} );
		if ( !isOpen || !list ) return;
		if ( list.start > 0 ) rows.push( moreBefore( entry.node, key, list, depth + 1 ) );
		list.entries.forEach( ( child ) => visit( child, depth + 1 ) );
		if ( list.start + list.entries.length < list.childCount ) {
			rows.push( moreAfter( entry.node, key, list, depth + 1 ) );
		}
	};
	visit( root, 0 );
	const shown = new Set( rows.map( ( row ) => row.key ) );
	const marked = [ ...path ].reverse().find( ( key ) => shown.has( key ) );
	return rows.map( ( row ) =>
		row.kind === "node" && row.key === marked ? { ...row, hasChromeBranch: true } : row
	);
};

export const parentRowOf = ( rows: readonly TreeRow[], index: number ) => {
	const depth = rows[index]?.depth ?? 0;
	for ( let candidate = index - 1; candidate >= 0; candidate-- ) {
		if ( ( rows[candidate]?.depth ?? 0 ) < depth ) return candidate;
	}
	return -1;
};
