import { describe, expect, test } from "bun:test";
import { changeIf, createChanges, createRevertBatches, pageWideChange } from "../../src/core/page/changeSources";
import type { ChangeKind, PageChange } from "../../src/shared/changes";
import { frameChangeId, inFrame, inOrder, isChangeIdList, maxRevertedChanges, seenOrderOf, valueChangeText } from "../../src/shared/changes";
import { isFrameAnswer, isFrameQuery, maxFrameChanges } from "../../src/shared/frames/frameQueries";

const change = ( id: string, kind: ChangeKind = "variable" ): PageChange => ( {
	id,
	kind,
	label: id,
	detail: "",
	node: null,
	frame: null
} );

const idsOf = ( changes: PageChange[] ) => changes.map( ( { id } ) => id );

describe("createChanges", () => {
	const setup = () => {
		const reverted: string[] = [];
		let outlined = true;
		const variables = [ "variable:a:--x", "variable:b:--y" ];
		const changes = createChanges( [
			() =>
				variables.map( ( id ) => ( {
					change: change( id ),
					revert: () => {
						reverted.push( id );
						variables.splice( variables.indexOf( id ), 1 );
					}
				} ) ),
			() =>
				changeIf(
					outlined,
					() => pageWideChange( "outline", "Outlines", "Every element" ),
					() => {
						reverted.push( "outline" );
						outlined = false;
					}
				)
		] );
		return { changes, reverted };
	};

	test("lists every source in source order", async () => {
		const { changes } = setup();
		expect( idsOf( await changes.list() ) ).toEqual( [
			"variable:a:--x",
			"variable:b:--y",
			"outline"
		] );
	});

	test("reverts only the listed ids it is given", async () => {
		const { changes, reverted } = setup();
		expect( await changes.revert( [ "outline", "variable:b:--y" ] ) ).toBe( 2 );
		expect( reverted ).toEqual( [ "variable:b:--y", "outline" ] );
		expect( idsOf( await changes.list() ) ).toEqual( [ "variable:a:--x" ] );
	});

	test("ignores ids that are not live changes", async () => {
		const { changes, reverted } = setup();
		expect( await changes.revert( [ "variable:zz:--x", "speed" ] ) ).toBe( 0 );
		expect( reverted ).toEqual( [] );
	});

	test("waits for sources that answer later and for their reverts", async () => {
		const framePins = [ "state:4" ];
		let unpinned = false;
		const changes = createChanges( [
			() => [ { change: change( "variable:a:--x" ), revert: () => {} } ],
			async () =>
				framePins.map( ( id ) => ( {
					change: inFrame( change( id, "state" ), "token", "iframe#preview" ),
					revert: async () => {
						await Promise.resolve();
						unpinned = true;
						framePins.splice( framePins.indexOf( id ), 1 );
					}
				} ) )
		] );
		const listed = await changes.list();
		expect( idsOf( listed ) ).toEqual( [ "variable:a:--x", "frame:token:state:4" ] );
		expect( await changes.revert( [ "frame:token:state:4" ] ) ).toBe( 1 );
		expect( unpinned ).toBe( true );
		expect( idsOf( await changes.list() ) ).toEqual( [ "variable:a:--x" ] );
	});

	test("page-wide changes use their kind as id and have no node", () => {
		expect( pageWideChange( "pageCss", "Page CSS", "Off" ) ).toEqual( {
			id: "pageCss",
			kind: "pageCss",
			label: "Page CSS",
			detail: "Off",
			node: null,
			frame: null
		} );
		expect( changeIf( false, () => change( "x" ), () => {} ) ).toEqual( [] );
	});
});

describe("frame changes", () => {
	test("a frame's change keeps its text, gets a frame id and the frame label", () => {
		const own = { ...change( "variable:3:--brand" ), node: { frame: "abc", id: 7 } };
		expect( inFrame( own, "abc", "iframe#preview" ) ).toEqual( {
			...own,
			id: frameChangeId( "abc", "variable:3:--brand" ),
			frame: "iframe#preview"
		} );
		expect( frameChangeId( "abc", "state:7" ) ).toBe( "frame:abc:state:7" );
	});

	test("reverts queued in one task go to each frame in one batch", async () => {
		const runs: [ string, string[] ][] = [];
		const queue = createRevertBatches( async ( key, ids ) => {
			runs.push( [ key, [ ...ids ] ] );
		} );
		const done = [
			queue( "a", "state:1" ),
			queue( "b", "state:2" ),
			queue( "a", "variable:1:--x" )
		];
		expect( runs ).toEqual( [] );
		await Promise.all( done );
		expect( runs ).toEqual( [ [ "a", [ "state:1", "variable:1:--x" ] ], [ "b", [
			"state:2"
		] ] ] );
		await queue( "a", "state:3" );
		expect( runs.at( -1 ) ).toEqual( [ "a", [ "state:3" ] ] );
	});

	test("frames answer only their own variable and state changes", () => {
		const own = { ...change( "variable:3:--brand" ), node: { frame: "abc", id: 7 } };
		expect( isFrameAnswer( "changes", "abc", [ own, change( "state:2", "state" ) ] ) ).toBe(
			true
		);
		expect( isFrameAnswer( "changes", "abc", [ { ...own, node: { frame: "other", id: 7 } } ] ) )
			.toBe( false );
		expect( isFrameAnswer( "changes", "abc", [ { ...own, node: { frame: null, id: 7 } } ] ) )
			.toBe( false );
		expect( isFrameAnswer( "changes", "abc", [ change( "outline", "outline" ) ] ) ).toBe(
			false
		);
		expect( isFrameAnswer( "changes", "abc", [ { ...own, frame: "iframe" } ] ) ).toBe( false );
		expect(
			isFrameAnswer(
				"changes",
				"abc",
				Array.from( { length: maxFrameChanges + 1 }, () => own )
			)
		)
			.toBe( false );
		expect( isFrameAnswer( "revertChanges", "abc", 2 ) ).toBe( true );
		expect( isFrameAnswer( "revertChanges", "abc", -1 ) ).toBe( false );
	});

	test("a revert asks a frame only with a short list of ids", () => {
		expect( isFrameQuery( { kind: "changes" } ) ).toBe( true );
		expect( isFrameQuery( { kind: "revertChanges", ids: [ "state:2" ] } ) ).toBe( true );
		expect( isFrameQuery( { kind: "revertChanges", ids: [ 2 ] } ) ).toBe( false );
		expect(
			isFrameQuery( {
				kind: "revertChanges",
				ids: Array.from( { length: maxRevertedChanges + 1 }, () => "x" )
			} )
		)
			.toBe( false );
	});
});

describe("seen order", () => {
	test("keeps rows where they were and adds new ones at the end", () => {
		const first = [ change( "b" ), change( "c" ) ];
		const order = seenOrderOf( first, [] );
		expect( order ).toEqual( [ "b", "c" ] );
		const second = [ change( "a" ), change( "b" ), change( "c" ) ];
		const next = seenOrderOf( second, order );
		expect( next ).toEqual( [ "b", "c", "a" ] );
		expect( idsOf( inOrder( second, next ) ) ).toEqual( [ "b", "c", "a" ] );
	});

	test("drops reverted rows without moving the rest", () => {
		const order = seenOrderOf( [ change( "c" ), change( "a" ) ], [ "b", "c", "a" ] );
		expect( order ).toEqual( [ "c", "a" ] );
		expect( idsOf( inOrder( [ change( "a" ), change( "c" ) ], order ) ) ).toEqual( [
			"c",
			"a"
		] );
	});
});

describe("text and validation", () => {
	test("says what a value changed from", () => {
		expect( valueChangeText( "#2563eb", "#00aa00" ) ).toBe( "#2563eb to #00aa00" );
		expect( valueChangeText( "", "4px" ) ).toBe( "set to 4px" );
	});

	test("accepts only short lists of text ids", () => {
		expect( isChangeIdList( [ "outline", "variable:a:--x" ] ) ).toBe( true );
		expect( isChangeIdList( [ 1 ] ) ).toBe( false );
		expect( isChangeIdList( "outline" ) ).toBe( false );
		expect( isChangeIdList( Array.from( { length: maxRevertedChanges + 1 }, () => "x" ) ) )
			.toBe(
				false
			);
	});
});
