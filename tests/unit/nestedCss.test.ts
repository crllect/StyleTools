import { describe, expect, test } from "bun:test";
import type { ComponentCapture, StyleRule, Variant } from "../../src/shared/capture/components";
import { nestedRulesCss, orderedDeclarations, overlaps, sharedGroupsOf } from "../../src/shared/capture/nestedCss";

const rule = ( className: string, declarations: string[], extra: Partial<StyleRule> = {} ) => ( {
	state: "default" as const,
	className,
	pseudoElement: "",
	declarations,
	...extra
} );

const captureOf = ( rules: StyleRule[], variants: Variant[] = [] ) =>
	( { className: "card", rules, variants, rootCss: "" } ) as unknown as ComponentCapture;

const variantOf = ( modifier: string, declarations: string[], parts: Variant["parts"] ) => ( {
	name: modifier,
	modifier,
	count: 1,
	text: "",
	declarations,
	parts
} );

const cssOf = ( rules: StyleRule[] ) =>
	nestedRulesCss( captureOf( rules ), {
		selectorFor: ( state ) => state === "hover" ? ":hover" : "",
		rootVariables: [],
		scopedCss: []
	} );

describe("overlaps", () => {
	test("sees shorthands and their longhands", () => {
		expect( overlaps( "padding", "padding-left" ) ).toBe( true );
		expect( overlaps( "font", "line-height" ) ).toBe( true );
		expect( overlaps( "inset", "top" ) ).toBe( true );
		expect( overlaps( "place-items", "align-items" ) ).toBe( true );
		expect( overlaps( "color", "background-color" ) ).toBe( false );
	});
});

describe("orderedDeclarations", () => {
	test("sorts by category", () => {
		expect( orderedDeclarations( [ "color: red;", "display: flex;", "padding: 0;" ] ) ).toEqual(
			[
				"display: flex;",
				"padding: 0;",
				"color: red;"
			]
		);
	});

	test("keeps the written order when sorting would flip a shorthand and its longhand", () => {
		const written = [ "place-items: center;", "align-items: start;" ];
		expect( orderedDeclarations( written ) ).toEqual( written );
	});
});

describe("nestedRulesCss", () => {
	test("nests children, own states and pseudo-elements under the root", () => {
		const css = cssOf( [
			rule( "card", [ "display: flex;" ] ),
			rule( "card__button", [ "color: red;" ] ),
			rule( "card__button", [ "opacity: 0.5;" ], { selfState: ":disabled" } ),
			rule( "card__button", [ "content: \"\";" ], { pseudoElement: "::before" } ),
			rule( "card", [ "color: blue;" ], { state: "hover" } )
		] );
		expect( css ).toContain( ".card {\n\tdisplay: flex;" );
		expect( css ).toContain( "\t.card__button {\n\t\tcolor: red;" );
		expect( css ).toContain( "\t\t&:disabled {\n\t\t\topacity: 0.5;" );
		expect( css ).toContain( "\t\t&::before {" );
		expect( css ).toContain( "\t&:hover {\n\t\tcolor: blue;" );
	});

	test("groups classes that share most of their declarations", () => {
		const shared = [
			"display: flex;",
			"align-items: center;",
			"justify-content: space-between;"
		];
		const css = cssOf( [
			rule( "card", [] ),
			rule( "card__header", [ ...shared, "margin-bottom: 12px;" ] ),
			rule( "card__label", [ ...shared, "gap: 6px;" ] )
		] );
		expect( css ).toContain( ".card__header,\n\t.card__label {" );
	});

	test("doesn't group a declaration its class also overrides with a longhand", () => {
		const css = cssOf( [
			rule( "card", [] ),
			rule( "card__a", [
				"padding: 0;",
				"display: flex;",
				"color: red;",
				"padding-left: 4px;"
			] ),
			rule( "card__b", [ "padding: 0;", "display: flex;", "color: red;", "margin: 0;" ] )
		] );
		expect( css ).not.toContain(
			".card__a,\n\t.card__b {\n\t\tdisplay: flex;\n\t\tpadding: 0;"
		);
	});

	test("writes a variant's parts inside its modifier block", () => {
		const css = nestedRulesCss(
			captureOf( [ rule( "card", [ "display: flex;" ] ) ], [
				variantOf( "card--bold", [], [ {
					className: "card__label",
					declarations: [ "font-weight: 700;" ]
				} ] ),
				variantOf( "card--red", [ "color: red;" ], [ {
					className: "card__icon",
					declarations: [ "fill: red;" ]
				} ] ),
				variantOf( "card--same", [], [ { className: "card__icon", declarations: [] } ] )
			] ),
			{ selectorFor: () => "", rootVariables: [], scopedCss: [] }
		);
		expect( css ).toContain( "\t&.card--bold {\n\t\t.card__label {\n\t\t\tfont-weight: 700;" );
		expect( css ).toContain(
			"\t&.card--red {\n\t\tcolor: red;\n\n\t\t.card__icon {\n\t\t\tfill: red;"
		);
		expect( css ).not.toContain( "card--same" );
	});
});

const flex = "display: flex;";
const centered = "align-items: center;";
const gapped = "gap: 4px;";
const red = "color: red;";
const bold = "font-weight: 700;";
const rounded = "border-radius: 4px;";

const groupsOf = ( entries: [ string, string[] ][] ) => sharedGroupsOf( new Map( entries ) );

describe("sharedGroupsOf", () => {
	test("takes the pair sharing the most first and widens it with every class holding all of it", () => {
		const { groups, remaining } = groupsOf( [
			[ "a", [ flex, centered, gapped, red ] ],
			[ "b", [ bold, flex, centered, gapped, red ] ],
			[ "c", [ flex, centered, gapped, red, rounded ] ],
			[ "d", [ flex, centered, gapped ] ]
		] );
		expect( groups ).toEqual( [
			{ classes: [ "a", "b", "c" ], declarations: [ flex, centered, gapped, red ] }
		] );
		expect( [ ...remaining ] ).toEqual( [
			[ "a", [] ],
			[ "b", [ bold ] ],
			[ "c", [ rounded ] ],
			[ "d", [ flex, centered, gapped ] ]
		] );
	});

	test("breaks ties by the first pair in class order", () => {
		const { groups } = groupsOf( [
			[ "a", [ red, bold, rounded ] ],
			[ "b", [ flex, centered, gapped ] ],
			[ "c", [ flex, centered, gapped ] ],
			[ "d", [ red, bold, rounded ] ]
		] );
		expect( groups.map( ( { classes } ) => classes ) ).toEqual( [ [ "a", "d" ], [
			"b",
			"c"
		] ] );
	});

	test("needs three declarations and half of each class", () => {
		expect( groupsOf( [ [ "a", [ flex, centered ] ], [ "b", [ flex, centered ] ] ] ).groups )
			.toEqual( [] );
		const many = [ bold, rounded, "opacity: 0.5;", "cursor: pointer;" ];
		expect(
			groupsOf( [ [ "a", [ flex, centered, gapped, ...many ] ], [ "b", [
				flex,
				centered,
				gapped
			] ] ] )
				.groups
		)
			.toEqual( [] );
	});

	test("keeps grouping what is left after each group", () => {
		const { groups, remaining } = groupsOf( [
			[ "a", [ flex, centered, gapped, red, bold, rounded ] ],
			[ "b", [ flex, centered, gapped, red, bold, rounded ] ],
			[ "c", [ flex, centered, gapped ] ],
			[ "d", [ flex, centered, gapped ] ]
		] );
		expect( groups ).toEqual( [
			{
				classes: [ "a", "b" ],
				declarations: [ flex, centered, gapped, red, bold, rounded ]
			},
			{ classes: [ "c", "d" ], declarations: [ flex, centered, gapped ] }
		] );
		expect( [ ...remaining.values() ].every( ( left ) => left.length === 0 ) ).toBe( true );
	});

	test("leaves out declarations a class overrides with an overlapping property", () => {
		const { groups } = groupsOf( [
			[ "a", [ "padding: 0;", flex, centered, gapped, "padding-left: 4px;" ] ],
			[ "b", [ "padding: 0;", flex, centered, gapped ] ]
		] );
		expect( groups ).toEqual( [ {
			classes: [ "a", "b" ],
			declarations: [ flex, centered, gapped ]
		} ] );
	});
});
