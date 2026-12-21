import { describe, expect, test } from "bun:test";
import { scriptTokens } from "../../src/pages/app/ui/scriptSyntax";

const kinds = ( code: string ) =>
	scriptTokens( code ).map( ( { kind, start, end } ) => [ kind, code.slice( start, end ) ] );

describe("scriptTokens", () => {
	test("marks keywords, calls, keys, strings, numbers and punctuation", () => {
		expect( kinds( "const total = sum( { size: 12, name: \"a\" } );" ) ).toEqual( [
			[ "keyword", "const" ],
			[ "function", "sum" ],
			[ "punctuation", "(" ],
			[ "punctuation", "{" ],
			[ "property", "size" ],
			[ "punctuation", ":" ],
			[ "number", "12" ],
			[ "punctuation", "," ],
			[ "property", "name" ],
			[ "punctuation", ":" ],
			[ "string", "\"a\"" ],
			[ "punctuation", "}" ],
			[ "punctuation", ")" ],
			[ "punctuation", ";" ]
		] );
	});

	test("splits userscript metadata keys out of their comment", () => {
		expect( kinds( "// @name Outline\n// plain" ) ).toEqual( [
			[ "comment", "// " ],
			[ "property", "@name" ],
			[ "comment", " Outline" ],
			[ "comment", "// plain" ]
		] );
	});

	test("tells regex literals from division", () => {
		expect( kinds( "x = /a\\/b[/]/g.test( y ) / 2" ) ).toEqual( [
			[ "string", "/a\\/b[/]/g" ],
			[ "punctuation", "." ],
			[ "function", "test" ],
			[ "punctuation", "(" ],
			[ "punctuation", ")" ],
			[ "number", "2" ]
		] );
		expect( kinds( "return /x/;" ).slice( 0, 2 ) ).toEqual( [
			[ "keyword", "return" ],
			[ "string", "/x/" ]
		] );
		expect( kinds( "a / b / c" ) ).toEqual( [] );
	});

	test("keeps template literals and block comments whole", () => {
		expect( kinds( "`a ${ b } c` /* note\nmore */" ) ).toEqual( [
			[ "string", "`a ${ b } c`" ],
			[ "comment", "/* note\nmore */" ]
		] );
	});

	test("ends an unterminated string at the line end", () => {
		expect( kinds( "'open\nlet" ) ).toEqual( [
			[ "string", "'open" ],
			[ "keyword", "let" ]
		] );
	});
});
