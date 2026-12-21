import { describe, expect, test } from "bun:test";
import { inlineImportedSheets } from "../../src/core/styles/styleSheets";

const readFrom = ( files: Record<string, string> ) => async ( url: string ) => files[url] ?? null;

describe("inlineImportedSheets", () => {
	const base = "https://cdn.example.com/styles/site.css";

	test("inlines an imported sheet and resolves both sheets' urls against their own url", async () => {
		const files = {
			"https://cdn.example.com/styles/theme.css":
				".b { background: url(icon.png); } .c { color: red; }",
			[base]: ".a { background: url(bg.png); }"
		};
		const result = await inlineImportedSheets(
			"@import url(\"theme.css\"); .a { background: url(bg.png); }",
			base,
			readFrom( files )
		);
		expect( result.isComplete ).toBe( true );
		expect( result.text ).toContain(
			`.b { background: url("https://cdn.example.com/styles/icon.png"); }`
		);
		expect( result.text ).toContain(
			`.a { background: url("https://cdn.example.com/styles/bg.png"); }`
		);
	});

	test("inlines nested imports recursively", async () => {
		const files = {
			"https://cdn.example.com/styles/a.css": "@import \"sub/b.css\"; .a { color: red; }",
			"https://cdn.example.com/styles/sub/b.css":
				"@import \"../c.css\"; .b { color: green; }",
			"https://cdn.example.com/styles/c.css": ".c { color: blue; }"
		};
		const result = await inlineImportedSheets(
			"@import \"a.css\";",
			base,
			readFrom( files )
		);
		expect( result.isComplete ).toBe( true );
		expect( result.text ).toContain( ".a { color: red; }" );
		expect( result.text ).toContain( ".b { color: green; }" );
		expect( result.text ).toContain( ".c { color: blue; }" );
	});

	test("keeps layer, supports and media conditions around an import", async () => {
		const files = {
			"https://cdn.example.com/styles/print.css": ".p { color: black; }"
		};
		const result = await inlineImportedSheets(
			"@import url(\"print.css\") layer(base) supports(display: grid) print;",
			base,
			readFrom( files )
		);
		expect( result.isComplete ).toBe( true );
		expect( result.text ).toBe(
			"@layer base {\n\t@supports (display: grid) {\n\t\t@media print {\n\t\t\t.p { color: black; }\n\t\t}\n\t}\n}\n"
		);
	});

	test("stops cycles and repeated imports of the same sheet", async () => {
		const files = {
			"https://cdn.example.com/styles/a.css": "@import \"b.css\"; .a { color: red; }",
			"https://cdn.example.com/styles/b.css": "@import \"a.css\"; .b { color: green; }",
			[base]: "@import \"a.css\"; .root { color: blue; }"
		};
		const result = await inlineImportedSheets(
			"@import \"a.css\"; .root { color: blue; }",
			base,
			readFrom( files )
		);
		expect( result.isComplete ).toBe( true );
		expect( result.text ).toContain( ".a { color: red; }" );
		expect( result.text ).toContain( ".b { color: green; }" );
		expect( result.text.match( /\.a \{ color: red; \}/g )?.length ).toBe( 1 );
	});

	test("marks the text incomplete when an import cannot be read", async () => {
		const result = await inlineImportedSheets(
			"@import \"missing.css\"; .a { color: red; }",
			base,
			readFrom( {} )
		);
		expect( result.isComplete ).toBe( false );
		expect( result.text ).toContain( ".a { color: red; }" );
	});

	test("marks the text incomplete past the depth limit", async () => {
		const files = Object.fromEntries(
			[ ...Array.from( { length: 12 }, ( _, index ) => index ) ].map( ( index ) => [
				`https://cdn.example.com/styles/s${index}.css`,
				index < 11
					? `@import "s${index + 1}.css"; .s${index} { color: red; }`
					: `.s${index} { color: red; }`
			] )
		);
		const result = await inlineImportedSheets(
			"@import \"s0.css\";",
			base,
			readFrom( files )
		);
		expect( result.isComplete ).toBe( false );
		expect( result.text ).toContain( ".s0 { color: red; }" );
		expect( result.text ).not.toContain( ".s11 { color: red; }" );
	});

	test("ignores @import inside comments and strings", async () => {
		const css =
			"/* @import \"missing.css\"; */ .a::before { content: \"@import 'missing.css';\"; }";
		const result = await inlineImportedSheets( css, base, readFrom( {} ) );
		expect( result.isComplete ).toBe( true );
		expect( result.text ).toBe( css );
	});

	test("takes bare layer and quoted imports", async () => {
		const files = {
			"https://cdn.example.com/styles/layered.css": ".l { color: red; }"
		};
		const result = await inlineImportedSheets(
			"@import 'layered.css' layer;",
			base,
			readFrom( files )
		);
		expect( result.isComplete ).toBe( true );
		expect( result.text ).toBe( "@layer {\n\t.l { color: red; }\n}\n" );
	});
});
