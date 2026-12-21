import { describe, expect, test } from "bun:test";
import { fencedOf, handoffOf, inlineCodeOf, tableCellOf } from "../../src/gallery/handoff";
import type { EntryContent, LibraryEntry, LoadedEntry } from "../../src/library/model";
import type { ComponentCapture } from "../../src/shared/capture/components";
import type { Token } from "../../src/shared/tokens/tokens";

const entryOf = ( name: string, kind: LibraryEntry["kind"] ) =>
	( { name, kind, sourceUrl: "https://example.com/" } ) as LibraryEntry;

const contentOf = ( content: Partial<EntryContent> ): EntryContent => ( {
	html: "",
	css: "",
	component: null,
	screen: null,
	tokens: null,
	recording: null,
	page: null,
	...content
} );

const code = {
	html: "<button class=\"button\">Save</button>",
	css: ".button {\n\tcolor: var(--brand);\n}\n",
	react: "",
	tailwind: "",
	tailwindReact: "",
	theme: "",
	js: ""
};

const captureOf = ( overrides: Partial<ComponentCapture> = {} ) =>
	( {
		name: "Save",
		kind: "button",
		className: "button",
		statesWithStyles: [ "default", "hover" ],
		equalStates: { hover: [ "focus" ] },
		anatomy: {
			width: 80,
			height: 32,
			padding: { top: 6, right: 12, bottom: 6, left: 12 },
			gap: 4,
			radius: 8,
			parts: []
		},
		variants: [],
		tokensUsed: [ "--brand" ],
		code,
		size: { width: 80.25, height: 32 },
		animations: [],
		assets: [ {
			name: "icon.svg",
			kind: "image",
			type: "image/svg+xml",
			size: 2048,
			source: "",
			data: ""
		} ],
		...overrides
	} ) as ComponentCapture;

const tokenOf = ( name: string, resolved: string, extra: Partial<Token> = {} ): Token => ( {
	name,
	path: [],
	type: "color",
	value: resolved,
	resolved,
	hex: null,
	pixels: null,
	modes: [],
	usage: 1,
	source: "variable",
	hiddenBy: null,
	...extra
} );

const tokens: LoadedEntry = {
	entry: entryOf( "Tokens", "tokens" ),
	content: contentOf( {
		tokens: [
			tokenOf( "--brand", "#3366ff", {
				modes: [ { selector: "[data-theme=\"dark\"]", conditions: [], value: "#99aaff" } ]
			} ),
			tokenOf( "--space-2", "8px", { type: "dimension", path: [ "spacing" ] } ),
			tokenOf( "--tw-hidden", "0", { hiddenBy: "Tailwind" } )
		]
	} )
};

const component = ( name: string, overrides: Partial<ComponentCapture> = {} ): LoadedEntry => ( {
	entry: entryOf( name, "component" ),
	content: contentOf( { component: captureOf( overrides ) } )
} );

const date = new Date( 2026, 11, 18 );

describe("handoff markdown", () => {
	test("fences grow past the longest backtick run", () => {
		expect( fencedOf( "css", "a {}\n\n" ) ).toBe( "```css\na {}\n```" );
		expect( fencedOf( "js", "const a = `x ``` y`;" ) ).toBe(
			"````js\nconst a = `x ``` y`;\n````"
		);
	});

	test("inline code and table cells stay intact", () => {
		expect( inlineCodeOf( "--brand" ) ).toBe( "`--brand`" );
		expect( inlineCodeOf( "a`b" ) ).toBe( "``a`b``" );
		expect( inlineCodeOf( "`a" ) ).toBe( "`` `a ``" );
		expect( tableCellOf( "a | b\n  c" ) ).toBe( "a \\| b c" );
	});

	test("lists tokens by group with their other modes", () => {
		const markdown = handoffOf( "example.com", [ tokens ], { optimized: true, date } );
		expect( markdown ).toStartWith(
			"# example.com\n\nSource: https://example.com/  \nExported 2026-12-18 with StyleTools"
		);
		expect( markdown ).toContain(
			"## Tokens\n\n### Colors\n\n| Variable | Value | Other modes |"
		);
		expect( markdown ).toContain(
			"| `--brand` | `#3366ff` | `[data-theme=\"dark\"]: #99aaff` |"
		);
		expect( markdown ).toContain(
			"### Spacing\n\n| Variable | Value | Other modes |\n| --- | --- | --- |\n| `--space-2` | `8px` |  |"
		);
		expect( markdown ).not.toContain( "--tw-hidden" );
		expect( markdown ).not.toContain( "## Components" );
	});

	test("writes facts and one html and css block per component", () => {
		const markdown = handoffOf( "example.com", [
			tokens,
			component( "Save" ),
			component( "Cancel", {
				code: { ...code, js: "button.onclick = () => {};" },
				variants: [ {
					name: "Ghost",
					modifier: "is-ghost",
					count: 3,
					text: "Ghost",
					declarations: [],
					parts: []
				} ],
				animations: [ {
					name: "pulse",
					className: "button",
					duration: 1000,
					delay: 0,
					iterations: null,
					easing: "ease-in-out",
					easingSamples: [],
					keyframes: "@keyframes pulse {\n\tto { opacity: 0.5; }\n}"
				} ]
			} )
		], { optimized: true, date } );
		expect( markdown ).toContain(
			"## Components\n\n### Save\n\n- Kind: button\n- Size: 80.3 × 32\n- States: Default, Hover - Focus"
		);
		expect( markdown ).toContain( "- Anatomy: padding 6 12 6 12, gap 4, radius 8" );
		expect( markdown ).toContain( "- Tokens: `--brand`" );
		expect( markdown ).toContain( "- Assets: `assets/icon.svg` (image/svg+xml, 2 KB)" );
		expect( markdown ).toContain( "- Variants: Ghost (`is-ghost`, 3 on the page)" );
		expect( markdown.match( /^```css$/gm )?.length ).toBe( 3 );
		expect( markdown.match( /^```html$/gm )?.length ).toBe( 2 );
		expect( markdown.match( /^```js$/gm )?.length ).toBe( 1 );
		expect( markdown ).toContain( "#### pulse" );
		expect( markdown ).toEndWith( "```\n" );
	});

	test("uses the unoptimized version when asked", () => {
		const unoptimizedCss = ".button-1 {\n\tcolor: red;\n}";
		const markdown = handoffOf( "example.com", [
			component( "Save", {
				unoptimized: {
					...captureOf(),
					code: { ...code, css: unoptimizedCss }
				}
			} )
		], { optimized: false, date } );
		expect( markdown ).toContain( unoptimizedCss );
		expect( markdown ).not.toContain( "var(--brand)" );
	});
});
