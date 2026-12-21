import { describe, expect, test } from "bun:test";
import { nameOfColor, paletteSteps, suggestionLabels, tailwindPalette, withSuggestedNames } from "../../src/shared/tokens/tokenSuggestions";
import type { Token, TokenSuggestion } from "../../src/shared/tokens/tokens";
import { isUnclearName } from "../../src/shared/tokens/tokens";

const capitalized = ( word: string ) => word.charAt( 0 ).toUpperCase() + word.slice( 1 );

const entries = Object.entries( tailwindPalette ).flatMap( ( [ family, steps ] ) =>
	steps.map( ( [ lightness, chroma, hue ], index ) => ( {
		label: `${capitalized( family )} ${paletteSteps[index]}`,
		key: `${lightness} ${chroma} ${hue}`,
		color: { lightness, chroma, hue }
	} ) )
);

const labelsOfKey = ( key: string ) =>
	entries.filter( ( entry ) => entry.key === key ).map( ( { label } ) => label );

const token = ( name: string, overrides: Partial<Token> = {} ): Token => ( {
	name,
	path: [ "color", name.slice( 2 ) ],
	type: "color",
	value: "#3b82f6",
	resolved: "#3b82f6",
	hex: "#3b82f6",
	pixels: null,
	modes: [],
	usage: 1,
	source: "variable",
	hiddenBy: null,
	...overrides
} );

const suggestion = ( overrides: Partial<TokenSuggestion> ): TokenSuggestion => ( {
	value: "#3b82f6",
	type: "color",
	hex: "#3b82f6",
	pixels: null,
	names: [ "--c1" ],
	usage: 3,
	...overrides
} );

describe("nameOfColor", () => {
	test("the table has 22 families of 11 steps", () => {
		expect( Object.keys( tailwindPalette ) ).toHaveLength( 22 );
		expect( entries ).toHaveLength( 242 );
	});

	test("every Tailwind color names itself", () => {
		for ( const { key, color } of entries ) {
			expect( labelsOfKey( key ) ).toContain( nameOfColor( color ) );
		}
	});

	test("black and white", () => {
		expect( nameOfColor( { lightness: 0, chroma: 0, hue: 0 } ) ).toBe( "Black" );
		expect( nameOfColor( { lightness: 1, chroma: 0, hue: 0 } ) ).toBe( "White" );
	});

	test("a gray between steps is Gray by lightness", () => {
		expect( nameOfColor( { lightness: 0.6, chroma: 0, hue: 0 } ) ).toBe( "Gray 500" );
		expect( nameOfColor( { lightness: 0.3, chroma: 0.01, hue: 120 } ) ).toBe( "Gray 800" );
	});

	test("a colorful value takes the nearest step", () => {
		expect( nameOfColor( { lightness: 0.62, chroma: 0.2, hue: 260 } ) ).toBe( "Blue 500" );
		expect( nameOfColor( { lightness: 0.64, chroma: 0.24, hue: 26 } ) ).toBe( "Red 500" );
	});
});

describe("suggestionLabels", () => {
	test("names colors, sizes, and tells duplicates apart by hex", () => {
		const blue = { lightness: 0.623, chroma: 0.214, hue: 259.815 };
		const labels = suggestionLabels(
			[
				suggestion( {} ),
				suggestion( { hex: "#3b83f6", value: "#3b83f6" } ),
				suggestion( { type: "dimension", hex: null, pixels: 16, value: "16px" } ),
				suggestion( { hex: "#123456", value: "#123456" } )
			],
			( { hex } ) => ( hex === "#123456" ? null : blue )
		);
		expect( labels ).toEqual( [ "Blue 500 #3b82f6", "Blue 500 #3b83f6", "16px", "#123456" ] );
	});
});

describe("withSuggestedNames", () => {
	test("renames the first member and drops the others", () => {
		const tokens = [ token( "--c1" ), token( "--c2" ), token( "--brand" ) ];
		const renamed = withSuggestedNames(
			tokens,
			[ suggestion( { names: [ "--c1", "--c2" ] } ) ],
			[ "Blue 500" ]
		);
		expect( renamed.map( ( { name } ) => name ) ).toEqual( [ "--color-blue-500", "--brand" ] );
		expect( renamed[0]?.path ).toEqual( [ "color", "blue", "500" ] );
	});

	test("sizes keep a valid name", () => {
		const renamed = withSuggestedNames(
			[ token( "--s1", { type: "dimension", hex: null, pixels: 0.5, value: "0.5px" } ) ],
			[ suggestion( { type: "dimension", hex: null, pixels: 0.5, names: [ "--s1" ] } ) ],
			[ "0.5px" ]
		);
		expect( renamed[0]?.name ).toBe( "--size-0_5px" );
	});
});

describe("isUnclearName", () => {
	test.each(
		[
			[ "--c1", true ],
			[ "--x", true ],
			[ "--a1b2c3", true ],
			[ "--c-500", true ],
			[ "--sc-7f3a2b", true ],
			[ "--_9xk2", true ],
			[ "--brand", false ],
			[ "--color-primary", false ],
			[ "--color-blue-500", false ],
			[ "--radius", false ],
			[ "--color-500", false ],
			[ "--size-2", false ],
			[ "--text-2xl", false ],
			[ "--mainBg", false ],
			[ "--tw-ring-color", false ]
		] as const
	)( "%s", ( name, expected ) => {
		expect( isUnclearName( name ) ).toBe( expected );
	} );
});
