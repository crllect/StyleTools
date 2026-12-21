import { describe, expect, test } from "bun:test";
import { colorMatrixValues, visionMatrices } from "../../src/shared/color/visionMatrices";

describe("vision matrices", () => {
	test("every row keeps white white", () => {
		for ( const matrix of Object.values( visionMatrices ) ) {
			for ( const row of matrix ) {
				expect( row.reduce( ( sum, weight ) => sum + weight, 0 ) ).toBeCloseTo( 1, 3 );
			}
		}
	});

	test("become a 4 by 5 feColorMatrix that keeps alpha", () => {
		const values = colorMatrixValues( visionMatrices.achromatopsia ).split( " " ).map( Number );
		expect( values ).toHaveLength( 20 );
		expect( values.slice( 0, 5 ) ).toEqual( [ 0.2126, 0.7152, 0.0722, 0, 0 ] );
		expect( values.slice( 15 ) ).toEqual( [ 0, 0, 0, 1, 0 ] );
	});
});
