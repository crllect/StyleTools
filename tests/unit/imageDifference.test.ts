import { describe, expect, test } from "bun:test";
import type { Pixels } from "../imageDifference";
import { compareImages, flatMatchOf, weightedMatchOf } from "../imageDifference";

const width = 80;
const height = 28;
const background = 210;
const ink = 30;

const buttonPicture = ( hasLabel: boolean ): Pixels => {
	const data = new Uint8ClampedArray( width * height * 4 );
	for ( let y = 0; y < height; y++ ) {
		for ( let x = 0; x < width; x++ ) {
			const isInk = hasLabel && y >= 10 && y < 18 && x >= 12 && x < 68 && x % 3 !== 0;
			const value = isInk ? ink : background;
			data.set( [ value, value, value, 255 ], ( y * width + x ) * 4 );
		}
	}
	return { width, height, data };
};

const options = { tolerance: 24, maxShift: 1 };

describe("compareImages", () => {
	test("equal pictures match fully, flat and weighted", () => {
		const difference = compareImages( buttonPicture( true ), buttonPicture( true ), {
			...options,
			edgeWeight: 8
		} );
		expect( flatMatchOf( difference ) ).toBe( 1 );
		expect( weightedMatchOf( difference ) ).toBe( 1 );
	});

	test("a missing label weighs much more than its share of pixels", () => {
		const difference = compareImages( buttonPicture( true ), buttonPicture( false ), {
			...options,
			edgeWeight: 8
		} );
		expect( flatMatchOf( difference ) ).toBeGreaterThan( 0.85 );
		expect( weightedMatchOf( difference ) ).toBeLessThan( 0.7 );
	});

	test("without an edge weight the weighted numbers are the flat ones", () => {
		const difference = compareImages( buttonPicture( true ), buttonPicture( false ), {
			...options,
			edgeWeight: 1
		} );
		expect( difference.weighted ).toEqual( {
			total: difference.pixels,
			differing: difference.differing
		} );
	});
});
