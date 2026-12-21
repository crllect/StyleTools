import { describe, expect, test } from "bun:test";
import { hostSelectorOf, hostSubjectOf, withoutBoundarySelectors } from "../../src/core/capture/css/scopedRules";

describe("hostSubjectOf", () => {
	test("a bare :host targets the host itself", () => {
		expect( hostSubjectOf( ":host" ) ).toBe( "*" );
	});

	test(":host with an argument keeps the argument and what follows", () => {
		expect( hostSubjectOf( ":host(.dark):hover" ) ).toBe( ".dark:hover" );
		expect( hostSubjectOf( ":host([open]:not(.a))::before" ) ).toBe( "[open]:not(.a)::before" );
	});

	test("selectors whose subject is inside the shadow tree are not host rules", () => {
		expect( hostSubjectOf( ":host .title" ) ).toBeNull();
		expect( hostSubjectOf( ":host-context(.dark)" ) ).toBeNull();
		expect( hostSubjectOf( ".title" ) ).toBeNull();
	});
});

describe("hostSelectorOf", () => {
	test("keeps only the parts that target the host", () => {
		expect( hostSelectorOf( ":host, .title, :host(.big)" ) ).toBe( "*, .big" );
		expect( hostSelectorOf( ".title" ) ).toBeNull();
	});
});

describe("withoutBoundarySelectors", () => {
	test("drops parts whose subject crosses a shadow boundary", () => {
		expect( withoutBoundarySelectors( ":host, ::slotted(p), x-card::part(label), .a" ) ).toBe(
			".a"
		);
	});

	test("keeps parts that only use :host as context", () => {
		expect( withoutBoundarySelectors( ":host(.dark) .title" ) ).toBe( ":host(.dark) .title" );
	});

	test("returns null when nothing is left", () => {
		expect( withoutBoundarySelectors( ":host" ) ).toBeNull();
	});
});
