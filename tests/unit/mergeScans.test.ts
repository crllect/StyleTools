import { describe, expect, test } from "bun:test";
import { documentOf, mergeTokenScans, plainTokenOf } from "../../src/core/tokens/mergeScans";
import type { DocumentTokens, PageTokens, Token, TokenScan } from "../../src/shared/tokens/tokens";

const token = ( name: string, value: string, usage: number ): Token => ( {
	name,
	path: [ "color", name.slice( 2 ) ],
	type: "color",
	value,
	resolved: value,
	hex: value,
	pixels: null,
	modes: [],
	usage,
	source: "variable",
	hiddenBy: null
} );

const scan = ( tokens: Token[], overrides: Partial<TokenScan> = {} ): TokenScan => ( {
	url: "http://localhost/",
	frameworks: [],
	tokens,
	usesByName: Object.fromEntries( tokens.map( ( { name, usage } ) => [ name, usage ] ) ),
	suggestions: [],
	unreadableSheets: 0,
	capped: false,
	...overrides
} );

const document = ( frame: string | null, label: string, tokens: Token[] ): DocumentTokens => ( {
	frame,
	label,
	scan: scan( tokens )
} );

const page = ( documents: DocumentTokens[], skippedFrames = 0 ): PageTokens => ( {
	url: "http://localhost/",
	documents,
	skippedFrames
} );

describe("mergeTokenScans", () => {
	test("joins a token with the same name and value across documents", () => {
		const merged = mergeTokenScans( page( [
			document( null, "", [ token( "--accent", "#ff0000", 3 ) ] ),
			document( "a", "127.0.0.1", [ token( "--accent", "#ff0000", 2 ) ] )
		] ) );
		expect( merged.tokens ).toHaveLength( 1 );
		expect( merged.tokens[0]?.usage ).toBe( 5 );
		expect( merged.tokens[0]?.frames ).toEqual( [ null, "a" ] );
		expect( merged.tokens[0]?.frameLabel ).toBeNull();
		expect( merged.usesByName["--accent"] ).toBe( 5 );
	});

	test("keeps one row per value when a name differs between documents", () => {
		const merged = mergeTokenScans( page( [
			document( null, "", [ token( "--accent", "#ff0000", 1 ) ] ),
			document( "a", "127.0.0.1", [ token( "--accent", "#00ff00", 4 ) ] )
		] ) );
		expect( merged.tokens.map( ( { value, frameLabel } ) => [ value, frameLabel ] ) ).toEqual( [
			[ "#ff0000", null ],
			[ "#00ff00", "127.0.0.1" ]
		] );
	});

	test("adds up sheets, caps, frameworks and skipped frames", () => {
		const merged = mergeTokenScans( page( [
			{
				frame: null,
				label: "",
				scan: scan( [], { unreadableSheets: 1, frameworks: [ "Bootstrap" ] } )
			},
			{
				frame: "a",
				label: "a",
				scan: scan( [], {
					unreadableSheets: 2,
					capped: true,
					frameworks: [ "Bootstrap", "MUI" ]
				} )
			}
		], 4 ) );
		expect( merged.unreadableSheets ).toBe( 3 );
		expect( merged.capped ).toBe( true );
		expect( merged.frameworks ).toEqual( [ "Bootstrap", "MUI" ] );
		expect( merged.skippedFrames ).toBe( 4 );
	});

	test("merges suggestions by value", () => {
		const suggestion = ( names: string[], usage: number ) => ( {
			value: "#123456",
			type: "color" as const,
			hex: "#123456",
			pixels: null,
			names,
			usage
		} );
		const merged = mergeTokenScans( page( [
			{
				frame: null,
				label: "",
				scan: scan( [], { suggestions: [ suggestion( [ "--a" ], 2 ) ] } )
			},
			{
				frame: "a",
				label: "a",
				scan: scan( [], { suggestions: [ suggestion( [ "--a", "--b" ], 3 ) ] } )
			}
		] ) );
		expect( merged.suggestions ).toEqual( [ suggestion( [ "--a", "--b" ], 5 ) ] );
	});

	test("finds the document a frame owns and strips merge fields", () => {
		const scanned = page( [ document( null, "", [] ), document( "a", "a", [] ) ] );
		expect( documentOf( scanned, "a" )?.label ).toBe( "a" );
		expect( documentOf( scanned, "b" ) ).toBeNull();
		const [ merged ] =
			mergeTokenScans( page( [ document( null, "", [ token( "--x", "#000000", 0 ) ] ) ] ) )
				.tokens;
		expect( merged && plainTokenOf( merged ) ).toEqual( token( "--x", "#000000", 0 ) );
	});
});
