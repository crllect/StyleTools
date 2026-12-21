import { describe, expect, test } from "bun:test";
import type { KnownFrame } from "../../src/shared/frames/frameTrees";
import { chainIn, frameAnchorOf, joinFrameLevels, singleEntryList } from "../../src/shared/frames/frameTrees";
import type { TreeEntry, TreeLevel } from "../../src/shared/properties";

const entry = ( name: string, frame: string | null, id: number, childCount = 0 ): TreeEntry => ( {
	node: { frame, id },
	name,
	hint: "block",
	childCount
} );

const level = ( parent: TreeEntry, children: TreeEntry[] ): TreeLevel => ( {
	parent,
	children: { entries: children, start: 0, childCount: children.length }
} );

const known = (
	token: string,
	parent: string | null,
	selector: string,
	url: string
): KnownFrame => ( { token, id: 1, selector, parent, url, label: token, depth: 1 } );

describe("joinFrameLevels", () => {
	test("runs from the top body through each iframe into the frame", () => {
		const topBody = entry( "body", null, 1, 1 );
		const topFrame = entry( "iframe#cross", null, 2, 1 );
		const crossBody = entry( "body", "a", 1, 2 );
		const nestedFrame = entry( "iframe#nested", "a", 2, 1 );
		const innerBody = entry( "body", "b", 1, 1 );
		const button = entry( "button", "b", 2 );
		const joined = joinFrameLevels( [
			[ level( topBody, [ topFrame ] ), level( topFrame, [] ) ],
			[
				level( crossBody, [ entry( "button#cross", "a", 3 ), nestedFrame ] ),
				level( nestedFrame, [] )
			],
			[ level( innerBody, [ button ] ), level( button, [] ) ]
		] );
		expect( joined.map( ( { parent } ) => parent.name ) ).toEqual( [
			"body",
			"iframe#cross",
			"body",
			"iframe#nested",
			"body",
			"button"
		] );
		expect( joined[1]?.children ).toEqual( singleEntryList( crossBody ) );
		expect( joined[1]?.parent.childCount ).toBe( 1 );
		expect( joined[3]?.children ).toEqual( singleEntryList( innerBody ) );
		expect( joined[2]?.children.entries.map( ( { name } ) => name ) ).toEqual( [
			"button#cross",
			"iframe#nested"
		] );
	});

	test("keeps a single document as it is", () => {
		const body = entry( "body", null, 1, 1 );
		const levels = [ level( body, [ entry( "main", null, 2 ) ] ) ];
		expect( joinFrameLevels( [ levels ] ) ).toEqual( levels );
	});
});

describe("frame chains", () => {
	const frames = [
		known( "a", null, "#cross", "http://127.0.0.1/frame-cross.html" ),
		known( "b", "a", "#nested", "http://localhost/frame-inner.html" ),
		known( "orphan", "missing", "#lost", "http://localhost/lost.html" )
	];

	test("walks from the top frame down to the token", () => {
		expect( chainIn( frames, "b" )?.map( ( { token } ) => token ) ).toEqual( [ "a", "b" ] );
	});

	test("drops a chain that never reaches the top", () => {
		expect( chainIn( frames, "orphan" ) ).toBeNull();
		expect( chainIn( frames, "unknown" ) ).toBeNull();
	});

	test("anchors a frame by its selector path and its own address", () => {
		expect( frameAnchorOf( frames, "b" ) ).toBe(
			"#cross #nested http://localhost/frame-inner.html"
		);
		expect( frameAnchorOf( frames, "orphan" ) ).toBeNull();
	});

	test("stops at the depth cap", () => {
		const loop = [ known( "x", "y", "#x", "u" ), known( "y", "x", "#y", "u" ) ];
		expect( chainIn( loop, "x" ) ).toBeNull();
	});
});
