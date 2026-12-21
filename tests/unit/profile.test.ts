import { describe, expect, test } from "bun:test";
import type { ProfileData, ScriptTiming } from "../../src/shared/profile";
import { functionComparisonOf, shortPlaceOf, timePerFunction } from "../../src/shared/profile";

const script = ( name: string, duration: number, forcedLayout = 0 ): ScriptTiming => ( {
	source: "https://example.com/app.js",
	name,
	invoker: "BUTTON#go.onclick",
	duration,
	forcedLayout
} );

const profileWith = ( frames: ScriptTiming[][] ): ProfileData => ( {
	url: "https://example.com/",
	title: "Example",
	label: "",
	createdAt: 0,
	session: { duration: 1000, layoutShift: 0, shifts: [], resources: 0, transferBytes: 0 },
	javascript: {
		longFrames: frames.map( ( scripts, index ) => ( {
			start: index * 100,
			duration: 80,
			blocking: 30,
			scripts
		} ) ),
		totalBlocking: 0,
		interactionToNextPaint: null,
		interactionTarget: "",
		scriptTime: [],
		userTiming: []
	},
	wasm: [],
	css: {
		sheets: 0,
		unreadableSheets: 0,
		rules: 0,
		selectors: 0,
		customProperties: 0,
		layers: 0,
		unusedRules: 0,
		unusedBytes: 0,
		unusedSample: [],
		maxSpecificity: "0,0,0",
		maxSpecificitySelector: "",
		averageSpecificity: 0
	},
	visuals: { filmstrip: [], final: null }
} );

describe("timePerFunction", () => {
	test("adds up each function across long frames, slowest first", () => {
		const profile = profileWith( [
			[ script( "render", 40, 10 ), script( "parse", 20 ) ],
			[ script( "render", 35, 5 ) ]
		] );
		expect( timePerFunction( profile ) ).toEqual( [
			{ ...script( "render", 75, 15 ), calls: 2 },
			{ ...script( "parse", 20 ), calls: 1 }
		] );
	});

	test("keeps the same name from different files apart", () => {
		const elsewhere = { ...script( "render", 10 ), source: "https://example.com/other.js" };
		expect( timePerFunction( profileWith( [ [ script( "render", 5 ), elsewhere ] ] ) ) )
			.toHaveLength(
				2
			);
	});

	test("lists nothing without long frames", () => {
		expect( timePerFunction( profileWith( [] ) ) ).toEqual( [] );
	});
});

describe("functionComparisonOf", () => {
	test("compares only functions present in both profiles", () => {
		const before = profileWith( [ [ script( "render", 50 ), script( "gone", 10 ) ] ] );
		const after = profileWith( [ [ script( "render", 30 ), script( "new", 10 ) ] ] );
		expect( functionComparisonOf( before, after ) ).toEqual( [
			{
				label: "render in app.js",
				before: "50 ms",
				after: "30 ms",
				delta: "-20 ms",
				isWorse: false,
				isBetter: true
			}
		] );
	});

	test("matches a function across builds whose script urls differ only by query or build hash", () => {
		const from = ( source: string, duration: number ) => ( {
			...script( "render", duration ),
			source
		} );
		const before = profileWith( [ [
			from( "https://example.com/page.html?build=1", 40 ),
			from( "https://example.com/assets/index-BvX3k2aQ.js", 10 )
		] ] );
		const after = profileWith( [ [
			from( "https://example.com/page.html?build=2", 90 ),
			from( "https://example.com/assets/index-Q8m1Zp4c.js", 15 ),
			from( "https://example.com/assets/vendor-3f2a1b9c.js", 5 )
		] ] );
		expect(
			functionComparisonOf( before, after ).map( ( { label, delta } ) => [ label, delta ] )
		)
			.toEqual( [
				[ "render in page.html", "+50 ms" ],
				[ "render in index-Q8m1Zp4c.js", "+5 ms" ]
			] );
	});
});

describe("shortPlaceOf", () => {
	test("keeps only the file name of a URL", () => {
		expect( shortPlaceOf( "https://example.com/assets/index-BvX3k2aQ.js" ) ).toBe(
			"index-BvX3k2aQ.js"
		);
	});

	test("uses the host when the URL has no path", () => {
		expect( shortPlaceOf( "https://example.com/" ) ).toBe( "example.com" );
	});

	test("keeps a non-URL place as is", () => {
		expect( shortPlaceOf( "BUTTON#go.onclick" ) ).toBe( "BUTTON#go.onclick" );
	});
});
