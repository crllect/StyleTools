import { describe, expect, test } from "bun:test";
import { segmentsTo } from "../../src/core/elements/distances";

const from = { left: 0, top: 0, width: 100, height: 40 };

describe("segmentsTo", () => {
	test("a vertical pixel edge measures across it only", () => {
		const to = {
			rect: { left: 140, top: -20, width: 0, height: 80 },
			quad: null,
			line: "vertical" as const
		};
		expect( segmentsTo( from, to ) ).toEqual( [
			{ fromX: 100, fromY: 20, toX: 140, toY: 20 }
		] );
	});

	test("a horizontal pixel edge measures down to it only", () => {
		const to = {
			rect: { left: -20, top: 140, width: 80, height: 0 },
			quad: null,
			line: "horizontal" as const
		};
		expect( segmentsTo( from, to ) ).toEqual( [
			{ fromX: 30, fromY: 40, toX: 30, toY: 140 }
		] );
	});

	test("without a line the along-edge distance is drawn too", () => {
		const to = { rect: { left: 140, top: 60, width: 0, height: 20 }, quad: null };
		expect( segmentsTo( from, to ) ).toHaveLength( 2 );
	});
});
