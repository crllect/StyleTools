import { describe, expect, test } from "bun:test";
import type { PixelEdgesNear } from "../../src/core/color/patchEdges";
import { noPixelEdges } from "../../src/core/color/patchEdges";
import { pixelTargetAt } from "../../src/core/elements/pixelTarget";

const distance = 6;
const pointer = { x: 143, y: 100 };

const edges = ( found: Partial<PixelEdgesNear> ): PixelEdgesNear => ( {
	...noPixelEdges,
	...found
} );

describe("pixelTargetAt", () => {
	test("gives nothing without edges", () => {
		expect( pixelTargetAt( noPixelEdges, pointer, distance ) ).toBeNull();
	});

	test("takes a vertical edge as a zero-width line centered on the pointer", () => {
		const found = edges( { vertical: [ { position: 140, start: 60, end: 180 } ] } );
		expect( pixelTargetAt( found, pointer, distance ) ).toEqual( {
			rect: { left: 140, top: 60, width: 0, height: 80 },
			quad: null,
			line: "vertical"
		} );
	});

	test("takes a horizontal edge as a zero-height line centered on the pointer", () => {
		const found = edges( { horizontal: [ { position: 104, start: 120, end: 200 } ] } );
		expect( pixelTargetAt( found, pointer, distance ) ).toEqual( {
			rect: { left: 120, top: 104, width: 46, height: 0 },
			quad: null,
			line: "horizontal"
		} );
	});

	test("keeps the distance lines at the pointer when the edge was read in a patch", () => {
		const found = edges( { vertical: [ { position: 140, start: 72, end: 129 } ] } );
		const target = pixelTargetAt( found, pointer, distance );
		expect( target && target.rect.top + target.rect.height / 2 ).toBe( pointer.y );
	});

	test("ends at the edge's end when the pointer is past it", () => {
		const found = edges( { vertical: [ { position: 140, start: 40, end: 97 } ] } );
		expect( pixelTargetAt( found, pointer, distance ) ).toEqual( {
			rect: { left: 140, top: 97, width: 0, height: 0 },
			quad: null,
			line: "vertical"
		} );
	});

	test("picks the nearest edge on each axis", () => {
		const found = edges( {
			vertical: [
				{ position: 138, start: 0, end: 300 },
				{ position: 145, start: 0, end: 300 }
			]
		} );
		expect( pixelTargetAt( found, pointer, distance )?.rect.left ).toBe( 145 );
	});

	test("ignores edges farther than the distance", () => {
		const found = edges( {
			vertical: [ { position: 150, start: 0, end: 300 } ],
			horizontal: [ { position: 90, start: 0, end: 300 } ]
		} );
		expect( pixelTargetAt( found, pointer, distance ) ).toBeNull();
	});

	test("takes the corner where both axes have an edge", () => {
		const found = edges( {
			vertical: [ { position: 140, start: 60, end: 180 } ],
			horizontal: [ { position: 98, start: 120, end: 200 } ]
		} );
		expect( pixelTargetAt( found, pointer, distance ) ).toEqual( {
			rect: { left: 140, top: 98, width: 0, height: 0 },
			quad: null
		} );
	});

	test("falls back to the nearest point on a curve", () => {
		const found = edges( { contour: { x: 146.5, y: 102.25 } } );
		expect( pixelTargetAt( found, pointer, distance ) ).toEqual( {
			rect: { left: 146.5, top: 102.25, width: 0, height: 0 },
			quad: null
		} );
	});
});
