import { describe, expect, test } from "bun:test";
import { coveringSpan, shownSpan, startLeadMs } from "../../src/tools/motion/recording/replayGhosts";

const fadeIn = { name: "in", from: 100, to: 700 };
const fadeOut = { name: "out", from: 700, to: 1300 };
const spans = [ fadeIn, fadeOut ];

describe("replay spans", () => {
	test("a recorded span covers its own samples only", () => {
		expect( coveringSpan( spans, 400 )?.name ).toBe( "in" );
		expect( coveringSpan( spans, 90 ) ).toBeNull();
		expect( coveringSpan( spans, 1400 ) ).toBeNull();
	});

	test("the later span wins where two meet", () => {
		expect( coveringSpan( spans, 700 )?.name ).toBe( "out" );
	});

	test("a span shows shortly before its first sample", () => {
		expect( shownSpan( spans, 100 - startLeadMs )?.name ).toBe( "in" );
		expect( shownSpan( spans, 100 - startLeadMs - 1 ) ).toBeNull();
	});

	test("a span still running is preferred over one about to start", () => {
		const first = { name: "first", from: 0, to: 500 };
		const next = { name: "next", from: 520, to: 900 };
		const overlapping = [ first, next ];
		expect( shownSpan( overlapping, 490 )?.name ).toBe( "first" );
		expect( shownSpan( overlapping, 510 )?.name ).toBe( "next" );
	});
});
