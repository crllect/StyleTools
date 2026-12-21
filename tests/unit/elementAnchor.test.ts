import { describe, expect, test } from "bun:test";
import type { AnchorFeatures, ElementAnchor } from "../../src/shared/elementAnchor";
import { anchorScore, bestAnchorMatch, isElementAnchor, normalizedText, perfectAnchorScore } from "../../src/shared/elementAnchor";
import { isVariableEdit } from "../../src/shared/toolViews";

const anchor: ElementAnchor = {
	hosts: "",
	selector: "ul.list > li.item:nth-child(3)",
	tag: "li",
	id: "",
	classes: [ "item", "item-active" ],
	text: "Third item",
	index: 2,
	path: [ "ul.list", "main", "body", "html" ]
};

const features = ( overrides: Partial<AnchorFeatures> ): AnchorFeatures => ( {
	tag: anchor.tag,
	id: anchor.id,
	classes: anchor.classes,
	text: anchor.text,
	index: anchor.index,
	path: anchor.path,
	...overrides
} );

describe("anchorScore", () => {
	test("an unchanged element scores the most", () => {
		expect( anchorScore( anchor, features( {} ), true ) ).toBe( perfectAnchorScore( anchor ) );
	});

	test("another tag never matches", () => {
		expect( anchorScore( anchor, features( { tag: "div" } ), true ) ).toBe( 0 );
	});
});

describe("bestAnchorMatch", () => {
	test("follows the text after a reorder and a renamed class", () => {
		const items = [
			{
				item: "first",
				features: features( { text: "First item", index: 2 } ),
				matchesSelector: true
			},
			{
				item: "third",
				features: features( { classes: [ "item", "item-current" ], index: 0 } ),
				matchesSelector: false
			},
			{
				item: "second",
				features: features( { text: "Second item", index: 1 } ),
				matchesSelector: false
			}
		];
		expect( bestAnchorMatch( anchor, items ) ).toBe( "third" );
	});

	test("gives up on a tie", () => {
		const twin = features( { index: 5 } );
		expect(
			bestAnchorMatch( anchor, [
				{ item: "a", features: twin, matchesSelector: false },
				{ item: "b", features: twin, matchesSelector: false }
			] )
		)
			.toBeNull();
	});

	test("gives up when the best is not above half", () => {
		const stranger = features( {
			classes: [ "other" ],
			text: "Something else",
			index: 9,
			path: [ "div", "section" ]
		} );
		expect(
			bestAnchorMatch( anchor, [ {
				item: "stranger",
				features: stranger,
				matchesSelector: false
			} ] )
		)
			.toBeNull();
	});

	test("an id alone is not enough, with its classes and path it is", () => {
		const withId = { ...anchor, id: "save" };
		const moved = features( { id: "save", classes: [], text: "Save", index: 0, path: [] } );
		expect(
			bestAnchorMatch( withId, [ {
				item: "moved",
				features: moved,
				matchesSelector: false
			} ] )
		)
			.toBeNull();
		expect(
			bestAnchorMatch( withId, [
				{
					item: "moved",
					features: { ...moved, classes: anchor.classes, path: anchor.path },
					matchesSelector: false
				}
			] )
		)
			.toBe( "moved" );
	});
});

describe("normalizedText", () => {
	test("collapses spaces and cuts at 40 characters", () => {
		expect( normalizedText( "  a\n\n  b  " ) ).toBe( "a b" );
		expect( normalizedText( "x".repeat( 60 ) ) ).toHaveLength( 40 );
	});
});

describe("isVariableEdit", () => {
	test("accepts root and element edits", () => {
		expect( isElementAnchor( anchor ) ).toBe( true );
		expect(
			isVariableEdit( { id: "root", target: "root", name: "--x", value: "red", before: "" } )
		)
			.toBe( true );
		expect(
			isVariableEdit( {
				id: "k3j2a9",
				target: anchor,
				name: "--x",
				value: "red",
				before: "blue"
			} )
		)
			.toBe( true );
	});

	test("rejects edits without the value from before the edit", () => {
		expect( isVariableEdit( { id: "root", target: "root", name: "--x", value: "red" } ) ).toBe(
			false
		);
	});

	test("rejects ids that could break the attribute selector and old shapes", () => {
		expect(
			isVariableEdit( { id: "a\"] *{", target: anchor, name: "--x", value: "red" } )
		)
			.toBe( false );
		expect( isVariableEdit( { selector: ":root", name: "--x", value: "red" } ) ).toBe( false );
		expect( isVariableEdit( { id: "a1", target: anchor, name: "color", value: "red" } ) ).toBe(
			false
		);
		expect(
			isVariableEdit( {
				id: "a1",
				target: { ...anchor, tag: "" },
				name: "--x",
				value: "red"
			} )
		)
			.toBe( false );
	});
});
