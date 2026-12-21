import { describe, expect, test } from "bun:test";
import { absolutizeSheetText } from "../../src/core/styles/schemeReplacements";

const base = "https://cdn.example.com/styles/site.css";

describe("absolutizeSheetText", () => {
	test("makes quoted @import strings absolute", () => {
		expect( absolutizeSheetText( "@import \"theme.css\" screen;", base ) ).toBe(
			"@import url(\"https://cdn.example.com/styles/theme.css\") screen;"
		);
		expect( absolutizeSheetText( "@import '../dark.css';", base ) ).toBe(
			"@import url(\"https://cdn.example.com/dark.css\");"
		);
	});

	test("makes url() references absolute, imports included", () => {
		expect( absolutizeSheetText( "@import url(parts/a.css);", base ) ).toBe(
			"@import url(\"https://cdn.example.com/styles/parts/a.css\");"
		);
		expect( absolutizeSheetText( "a { background: url('img/x.png'); }", base ) ).toBe(
			"a { background: url(\"https://cdn.example.com/styles/img/x.png\"); }"
		);
	});

	test("leaves absolute and data urls alone", () => {
		const css =
			"@import \"https://other.example/a.css\"; a { background: url(data:image/png;base64,AA); }";
		expect( absolutizeSheetText( css, base ) ).toBe(
			"@import url(\"https://other.example/a.css\"); a { background: url(data:image/png;base64,AA); }"
		);
	});
});
