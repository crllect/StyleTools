import { describe, expect, test } from "bun:test";
import { branchPaths } from "../../src/pages/app/ui/shapes";
import type { TreeRow } from "../../src/pages/app/views/inspect/treeRows";
import { indentOf, parentRowOf, pathKeysOf, rowsOf, withLevels, withList } from "../../src/pages/app/views/inspect/treeRows";
import { mergeTreeLists, windowStartAround } from "../../src/shared/frames/treeLists";
import type { ElementTree, NodeRef, TreeEntry, TreeList } from "../../src/shared/properties";
import { isNodeRef, nodeKeyOf } from "../../src/shared/properties";

const node = ( id: number, frame: string | null = null ): NodeRef => ( { frame, id } );

const entry = ( id: number, childCount = 0 ): TreeEntry => ( {
	node: node( id ),
	name: `e${id}`,
	hint: "block",
	childCount
} );

const list = (
	entries: TreeEntry[],
	start = 0,
	childCount = start + entries.length
): TreeList => ( {
	entries,
	start,
	childCount
} );

const key = ( id: number ) => nodeKeyOf( node( id ) );

const nameOf = ( row: TreeRow ) => row.kind === "node" ? row.entry.name : row.key;

const body = entry( 1, 3 );
const header = entry( 2, 0 );
const main = entry( 3, 2 );
const footer = entry( 4, 1 );
const heading = entry( 5, 2 );
const paragraph = entry( 6, 0 );

const selectionInMain: ElementTree = {
	selected: heading.node,
	levels: [
		{ parent: body, children: list( [ header, main, footer ] ) },
		{ parent: main, children: list( [ heading, paragraph ] ) },
		{ parent: heading, children: list( [ entry( 7 ), entry( 8 ) ] ) }
	]
};

const shapeOf = ( tree: ElementTree, open = new Set( pathKeysOf( tree ) ) ) => ( {
	lists: withLevels( new Map(), tree ),
	open,
	root: body,
	path: pathKeysOf( tree )
} );

describe("rowsOf", () => {
	test("lists rows in document order, children right under their parent", () => {
		const rows = rowsOf( shapeOf( selectionInMain ) );
		expect( rows.map( nameOf ) ).toEqual( [ "e1", "e2", "e3", "e5", "e7", "e8", "e6", "e4" ] );
		expect( rows.map( ( row ) => row.depth ) ).toEqual( [ 0, 1, 1, 2, 3, 3, 2, 1 ] );
	});

	test("marks the selection as current and gives it the chrome branch", () => {
		const rows = rowsOf( shapeOf( selectionInMain ) );
		const current = rows.filter( ( row ) => row.kind === "node" && row.isCurrent );
		expect( current.map( nameOf ) ).toEqual( [ "e5" ] );
		const marked = rows.filter( ( row ) => row.kind === "node" && row.hasChromeBranch );
		expect( marked.map( nameOf ) ).toEqual( [ "e5" ] );
	});

	test("a collapsed ancestor hides the selection and takes the chrome branch", () => {
		const open = new Set( pathKeysOf( selectionInMain ) );
		open.delete( key( 3 ) );
		const rows = rowsOf( shapeOf( selectionInMain, open ) );
		expect( rows.map( nameOf ) ).toEqual( [ "e1", "e2", "e3", "e4" ] );
		const marked = rows.find( ( row ) => row.kind === "node" && row.hasChromeBranch );
		expect( marked && nameOf( marked ) ).toBe( "e3" );
	});

	test("rows with children report whether they are open", () => {
		const rows = rowsOf( shapeOf( selectionInMain ) );
		const footerRow = rows.find( ( row ) => row.key === key( 4 ) );
		expect( footerRow?.kind === "node" && footerRow.isOpen ).toBe( false );
		const mainRow = rows.find( ( row ) => row.key === key( 3 ) );
		expect( mainRow?.kind === "node" && mainRow.isOpen ).toBe( true );
	});

	test("an open row without a loaded list shows no children", () => {
		const open = new Set( [ ...pathKeysOf( selectionInMain ), key( 4 ) ] );
		const rows = rowsOf( shapeOf( selectionInMain, open ) );
		expect( rows.map( nameOf ).slice( -1 ) ).toEqual( [ "e4" ] );
	});

	test("a window in the middle of a long list gets more rows on both sides", () => {
		const children = Array.from( { length: 3 }, ( _, index ) => entry( 100 + index ) );
		const tree: ElementTree = {
			selected: body.node,
			levels: [ { parent: body, children: list( children, 50, 120 ) } ]
		};
		const rows = rowsOf( shapeOf( tree ) );
		const more = rows.filter( ( row ) => row.kind === "more" );
		expect( more.map( ( row ) => row.kind === "more" && [ row.count, row.start ] ) ).toEqual( [
			[ 50, 10 ],
			[ 67, 53 ]
		] );
		expect( rows[1]?.kind ).toBe( "more" );
		expect( rows[rows.length - 1]?.kind ).toBe( "more" );
		const before = rows[1];
		expect( before?.kind === "more" && before.keptKey ).toBe( key( 100 ) );
	});
});

describe("parentRowOf", () => {
	test("finds the nearest row above with a smaller depth", () => {
		const rows = rowsOf( shapeOf( selectionInMain ) );
		const paragraphIndex = rows.findIndex( ( row ) => row.key === key( 6 ) );
		expect( rows[parentRowOf( rows, paragraphIndex )]?.key ).toBe( key( 3 ) );
		expect( parentRowOf( rows, 0 ) ).toBe( -1 );
	});
});

describe("indentOf", () => {
	test("16px per level for ten levels, then 8px, capped at 240px", () => {
		expect( indentOf( 0 ) ).toBe( 0 );
		expect( indentOf( 3 ) ).toBe( 48 );
		expect( indentOf( 10 ) ).toBe( 160 );
		expect( indentOf( 12 ) ).toBe( 176 );
		expect( indentOf( 40 ) ).toBe( 240 );
	});
});

describe("tree lists", () => {
	test("a window centers on the path child and stays inside the list", () => {
		expect( windowStartAround( 5, 10 ) ).toBe( 0 );
		expect( windowStartAround( 100, 200 ) ).toBe( 80 );
		expect( windowStartAround( 199, 200 ) ).toBe( 160 );
	});

	test("touching windows of the same list merge", () => {
		const first = list( [ entry( 10 ), entry( 11 ) ], 0, 5 );
		const second = list( [ entry( 12 ), entry( 13 ) ], 2, 5 );
		const merged = mergeTreeLists( first, second );
		expect( merged.start ).toBe( 0 );
		expect( merged.entries.map( ( item ) => item.node.id ) ).toEqual( [ 10, 11, 12, 13 ] );
	});

	test("a list whose children changed replaces the old one", () => {
		const first = list( [ entry( 10 ), entry( 11 ) ], 0, 5 );
		const changed = list( [ entry( 20 ), entry( 21 ) ], 1, 5 );
		expect( mergeTreeLists( first, changed ) ).toEqual( changed );
		const grown = list( [ entry( 10 ), entry( 11 ) ], 0, 6 );
		expect( mergeTreeLists( first, grown ) ).toEqual( grown );
	});

	test("withList merges loaded children into the cache", () => {
		const lists = withLevels( new Map(), selectionInMain );
		const next = withList( lists, footer.node, list( [ entry( 9 ) ] ) );
		expect( next.get( key( 4 ) )?.entries.map( ( item ) => item.node.id ) ).toEqual( [ 9 ] );
		expect( lists.has( key( 4 ) ) ).toBe( false );
	});
});

describe("isNodeRef", () => {
	test("accepts top-document and frame nodes only", () => {
		expect( isNodeRef( node( 4 ) ) ).toBe( true );
		expect( isNodeRef( node( 4, "token" ) ) ).toBe( true );
		expect( isNodeRef( { frame: null, id: -1 } ) ).toBe( false );
		expect( isNodeRef( { frame: null, id: 1.5 } ) ).toBe( false );
		expect( isNodeRef( { frame: "x".repeat( 65 ), id: 1 } ) ).toBe( false );
		expect( isNodeRef( { id: 1 } ) ).toBe( false );
	});
});

describe("branchPaths", () => {
	const at = ( depth: number, y: number, selected = false ) => ( {
		x: 12 + depth * 16,
		y,
		depth,
		selected
	} );

	test("each branch starts at its own parent, not at an earlier sibling's child", () => {
		const nodes = [ at( 0, 16 ), at( 1, 48 ), at( 2, 80 ), at( 1, 112 ) ];
		const paths = branchPaths( nodes );
		const byIndex = new Map( paths.map( ( path ) => [ path.index, path ] ) );
		expect( byIndex.get( 2 )?.from[0] ).toBe( 28 + 3.5 );
		expect( byIndex.get( 3 )?.from ).toEqual( [ 12 + 3.5, 16 + 8 ] );
		expect( byIndex.get( 3 )?.to ).toEqual( [ 28 - 4, 112 ] );
	});

	test("the selected branch draws last and corners never overshoot", () => {
		const nodes = [ at( 0, 16 ), at( 1, 48, true ), at( 1, 80 ) ];
		const paths = branchPaths( nodes );
		expect( paths[paths.length - 1]?.selected ).toBe( true );
		const tight = branchPaths( [ { x: 12, y: 16, depth: 0, selected: false }, {
			x: 18,
			y: 30,
			depth: 1,
			selected: false
		} ] );
		expect( tight[0]?.d ).not.toContain( "NaN" );
		expect( tight[0]?.to[0] ).toBeGreaterThanOrEqual( tight[0]?.from[0] ?? 0 );
	});
});
