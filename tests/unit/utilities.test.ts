import { describe, expect, test } from "bun:test";
import { lastClassOf, positiveValueOf, themeNamesForClass, utilityOf, utilityTokenOf } from "../../src/core/tokens/utilities";

Reflect.set( globalThis, "CSS", { supports: () => false } );

const styleWith = ( declarations: Record<string, string> ) =>
	( {
		getPropertyValue: ( property: string ) => declarations[property] ?? ""
	} ) as unknown as CSSStyleDeclaration;

describe("utilityOf", () => {
	test("reads arbitrary values", () => {
		expect( utilityOf( "bg-[#123456]" ) ).toEqual( {
			utility: "bg-[#123456]",
			isNegative: false,
			arbitrary: "#123456"
		} );
	});

	test("cuts variants and opacity only outside brackets", () => {
		expect( utilityOf( "hover:bg-[#123456]/50" ) ).toEqual( {
			utility: "bg-[#123456]",
			isNegative: false,
			arbitrary: "#123456"
		} );
		expect( utilityOf( "bg-[url(https://a/b)]" )?.arbitrary ).toBe( "url(https://a/b)" );
		expect( utilityOf( "w-[calc(100%/2)]" )?.arbitrary ).toBe( "calc(100%/2)" );
		expect( utilityOf( "[&:hover]:p-4" ) ).toEqual( {
			utility: "p-4",
			isNegative: false,
			arbitrary: null
		} );
	});

	test("reads negative utilities", () => {
		expect( utilityOf( "-mt-4" ) ).toEqual( {
			utility: "mt-4",
			isNegative: true,
			arbitrary: null
		} );
		expect( utilityOf( "md:-mx-2" ) ).toEqual( {
			utility: "mx-2",
			isNegative: true,
			arbitrary: null
		} );
		expect( utilityOf( "!-mt-4" )?.isNegative ).toBe( true );
	});

	test("has no family for arbitrary properties", () => {
		expect( utilityOf( "[color:red]" ) ).toBeNull();
		expect( utilityOf( "hover:[color:red]" ) ).toBeNull();
	});

	test("keeps plain utilities and their opacity cut", () => {
		expect( utilityOf( "bg-blue-500/50" )?.utility ).toBe( "bg-blue-500" );
		expect( utilityOf( "!p-4" )?.utility ).toBe( "p-4" );
	});
});

describe("utilityTokenOf", () => {
	test("names an arbitrary color by its bracket text", () => {
		const style = styleWith( { "background-color": "rgb(18, 52, 86)" } );
		expect( utilityTokenOf( "bg-[#123456]", style ) ).toEqual( {
			name: "color-[#123456]",
			path: [ "color", "arbitrary", "#123456" ],
			value: "rgb(18, 52, 86)",
			isNegative: false
		} );
		expect( utilityTokenOf( "hover:bg-[#123456]/50", style )?.name ).toBe( "color-[#123456]" );
	});

	test("tells arbitrary font sizes from colors by the value", () => {
		const size = utilityTokenOf( "text-[length:14px]", styleWith( { "font-size": "14px" } ) );
		expect( size?.path ).toEqual( [ "text", "arbitrary", "14px" ] );
		expect( utilityTokenOf( "text-[14px]", styleWith( { "font-size": "14px" } ) )?.path )
			.toEqual(
				[ "text", "arbitrary", "14px" ]
			);
		expect(
			utilityTokenOf( "text-[#fff]", styleWith( { color: "rgb(255, 255, 255)" } ) )?.path
		)
			.toEqual( [ "color", "arbitrary", "#fff" ] );
	});

	test("turns underscores into spaces in the path", () => {
		const token = utilityTokenOf(
			"shadow-[0_0_2px_red]",
			styleWith( { "--tw-shadow": "0 0 2px red" } )
		);
		expect( token?.path ).toEqual( [ "shadow", "arbitrary", "0 0 2px red" ] );
	});

	test("gives the positive token for negative utilities", () => {
		expect( utilityTokenOf( "-mt-4", styleWith( { "margin-top": "-1rem" } ) ) ).toEqual( {
			name: "spacing-4",
			path: [ "spacing", "4" ],
			value: "1rem",
			isNegative: true
		} );
		expect(
			utilityTokenOf( "md:-mx-2", styleWith( { "margin-left": "calc(0.5rem * -1)" } ) )?.value
		)
			.toBe( "0.5rem" );
	});

	test("has no token without a family", () => {
		expect( utilityTokenOf( "w-[calc(100%/2)]", styleWith( { width: "50%" } ) ) ).toBeNull();
		expect( utilityTokenOf( "[color:red]", styleWith( { color: "red" } ) ) ).toBeNull();
	});
});

describe("positiveValueOf", () => {
	test("strips the sign or the negative calc", () => {
		expect( positiveValueOf( "-1rem" ) ).toBe( "1rem" );
		expect( positiveValueOf( "calc(0.5rem * -1)" ) ).toBe( "0.5rem" );
		expect( positiveValueOf( "calc(var(--spacing) * -4)" ) ).toBe( "calc(var(--spacing) * 4)" );
		expect( positiveValueOf( "var(--x)" ) ).toBe( "var(--x)" );
	});
});

describe("themeNamesForClass", () => {
	test("has no theme names for arbitrary values", () => {
		expect( themeNamesForClass( "bg-[#123456]" ) ).toEqual( [] );
		expect( themeNamesForClass( "hover:bg-blue-500/50" ) ).toContain( "--color-blue-500" );
	});
});

describe("lastClassOf", () => {
	test("unescapes brackets, hashes and slashes", () => {
		expect( lastClassOf( ".bg-\\[\\#123456\\]" ) ).toBe( "bg-[#123456]" );
		expect( lastClassOf( ".hover\\:bg-\\[\\#123456\\]\\/50:hover" ) ).toBe(
			"hover:bg-[#123456]/50"
		);
	});

	test("keeps a leading minus", () => {
		expect( lastClassOf( ".-mt-4" ) ).toBe( "-mt-4" );
	});

	test("decodes hex escapes", () => {
		expect( lastClassOf( ".\\32 xl\\:p-4" ) ).toBe( "2xl:p-4" );
	});
});
