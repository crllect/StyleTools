import { describe, expect, test } from "bun:test";
import type { DeclaredName } from "../../src/core/tokens/frameworks";
import { detectFrameworks, hiddenByFor, radixHues, scalePathOf } from "../../src/core/tokens/frameworks";

const declared = ( names: string[], selector = ":root", context: string[] = [] ): DeclaredName[] =>
	names.map( ( name ) => ( { name, selector, context } ) );

const detect = ( names: string[], context: string[] = [] ) =>
	detectFrameworks( { declared: declared( names, ":root", context ), registeredProperties: [] } );

const steps = ( prefix: string, from: number, to: number ) =>
	Array.from( { length: to - from + 1 }, ( _, index ) => `${prefix}${from + index}` );

const fullOpenProps = [
	...steps( "--size-", 1, 15 ),
	...steps( "--size-fluid-", 1, 10 ),
	...steps( "--font-size-", 0, 8 ),
	...steps( "--font-weight-", 1, 9 ),
	...steps( "--radius-", 1, 6 ),
	"--radius-round",
	...steps( "--radius-blob-", 1, 5 ),
	...steps( "--ease-", 1, 5 ),
	...steps( "--ease-out-", 1, 5 ),
	...steps( "--ease-elastic-out-", 1, 5 ),
	...steps( "--shadow-", 1, 6 ),
	"--shadow-color",
	"--shadow-strength",
	...steps( "--gray-", 0, 12 ),
	...steps( "--blue-", 0, 12 ),
	"--animation-fade-in",
	...steps( "--layer-", 1, 5 )
];

const tailwindV4 = [
	"--color-blue-500",
	"--color-red-500",
	"--color-gray-200",
	"--shadow-md",
	"--shadow-2xs",
	"--radius-lg",
	"--radius-2xl",
	"--ease-in",
	"--ease-in-out",
	"--font-weight-bold",
	"--text-sm",
	"--animate-spin",
	"--spacing",
	"--blur-xs"
];

describe("detectFrameworks", () => {
	test("finds Open Props from its families", () => {
		expect( detect( fullOpenProps ) ).toContain( "Open Props" );
	});

	test("finds a tree-shaken Open Props build with four families", () => {
		const shaken = [ "--size-3", "--radius-2", "--shadow-2", "--gray-7", "--gray-0" ];
		expect( detect( shaken ) ).toEqual( [ "Open Props" ] );
	});

	test("needs four Open Props families", () => {
		expect( detect( [ "--size-3", "--radius-2", "--gray-7" ] ) ).toEqual( [] );
	});

	test("does not take Tailwind v4 for Open Props or Radix", () => {
		const found = detect( tailwindV4, [ "@layer theme" ] );
		expect( found ).toEqual( [ "Tailwind v4" ] );
	});

	test("finds a Radix scale of twelve steps", () => {
		expect( detect( steps( "--blue-", 1, 12 ) ) ).toEqual( [ "Radix Colors" ] );
	});

	test("finds a Radix scale missing a step or two", () => {
		expect( detect( steps( "--tomato-", 1, 10 ) ) ).toEqual( [ "Radix Colors" ] );
	});

	test("finds Radix alpha steps alone", () => {
		expect( detect( [ "--slate-a3" ] ) ).toEqual( [ "Radix Colors" ] );
	});

	test("a scale with step 0 is Open Props, not Radix", () => {
		expect( detect( steps( "--blue-", 0, 12 ) ) ).toEqual( [] );
	});

	test("a short scale is not Radix", () => {
		expect( detect( steps( "--blue-", 1, 5 ) ) ).toEqual( [] );
	});

	test("knows the 31 Radix hues", () => {
		expect( radixHues ).toHaveLength( 31 );
		expect( new Set( radixHues ).size ).toBe( 31 );
	});

	test("keeps the older frameworks", () => {
		expect(
			detectFrameworks( {
				declared: declared( [ "--tw-ring-shadow" ], "*, ::before, ::after" ),
				registeredProperties: []
			} )
		)
			.toEqual( [ "Tailwind v3" ] );
		expect(
			detectFrameworks( { declared: [], registeredProperties: [ "--tw-shadow" ] } )
		)
			.toEqual( [ "Tailwind v4" ] );
		expect( detect( [ "--bs-primary" ] ) ).toEqual( [ "Bootstrap" ] );
		expect( detect( [ "--mui-palette" ] ) ).toEqual( [ "MUI" ] );
		expect(
			detect( [ "--background", "--foreground", "--primary", "--muted", "--ring" ] )
		)
			.toEqual( [ "shadcn" ] );
	});
});

describe("hiddenByFor", () => {
	test("hides Radix primitive internals", () => {
		const hiddenBy = hiddenByFor( [] );
		expect( hiddenBy( { name: "--radix-popper-anchor-width", selector: "div" } ) ).toBe(
			"Radix"
		);
		expect( hiddenBy( { name: "--blue-9", selector: ":root" } ) ).toBeNull();
	});

	test("hides Open Props media helpers only with Open Props", () => {
		const name = "--shadow-color-@media:dark";
		expect( hiddenByFor( [ "Open Props" ] )( { name, selector: ":root" } ) ).toBe(
			"Open Props"
		);
		expect( hiddenByFor( [] )( { name, selector: ":root" } ) ).toBeNull();
	});
});

describe("scalePathOf", () => {
	test("files Radix steps under color, hue and step", () => {
		expect( scalePathOf( "--blue-9", [ "Radix Colors" ] ) ).toEqual( [ "color", "blue", "9" ] );
		expect( scalePathOf( "--blue-a3", [ "Radix Colors" ] ) ).toEqual( [
			"color",
			"blue",
			"a3"
		] );
	});

	test("files Open Props steps under color, hue and step", () => {
		expect( scalePathOf( "--gray-0", [ "Open Props" ] ) ).toEqual( [ "color", "gray", "0" ] );
		expect( scalePathOf( "--choco-12", [ "Open Props" ] ) ).toEqual( [
			"color",
			"choco",
			"12"
		] );
	});

	test("leaves names alone without the framework", () => {
		expect( scalePathOf( "--blue-9", [] ) ).toBeNull();
		expect( scalePathOf( "--blue-9", [ "Tailwind v4" ] ) ).toBeNull();
		expect( scalePathOf( "--size-3", [ "Open Props" ] ) ).toBeNull();
	});
});
