import { describe, expect, test } from "bun:test";
import { authoredStateSize, followsParent, hasContent, isStepProperty, layoutAllowance } from "../../src/core/capture/states/stateDeltas";

describe("followsParent", () => {
	test("a child that followed its parent before and after can be dropped", () => {
		expect( followsParent( "white", "white", "red", "red" ) ).toBe( true );
	});

	test("a child that had its own value before keeps its state rule", () => {
		expect( followsParent( "grey", "white", "white", "white" ) ).toBe( false );
	});

	test("a child that ends up different from its parent keeps its state rule", () => {
		expect( followsParent( "white", "white", "red", "white" ) ).toBe( false );
	});

	test("an unknown value never counts as following", () => {
		expect( followsParent( undefined, undefined, "red", "red" ) ).toBe( false );
	});
});

describe("layoutAllowance", () => {
	const inStates = new Map( [ [ "width", new Set( [ "100%" ] ) ], [
		"margin-left",
		new Set( [ "8px" ] )
	] ] );

	test("non-layout properties always count", () => {
		const allows = layoutAllowance( new Map(), false );
		expect( allows( "color" ) ).toBe( true );
		expect( allows( "transform" ) ).toBe( true );
	});

	test("inner parts keep layout changes a state rule declares", () => {
		const allows = layoutAllowance( inStates, false );
		expect( allows( "width" ) ).toBe( true );
		expect( allows( "margin-left" ) ).toBe( true );
		expect( allows( "height" ) ).toBe( false );
		expect( allows( "left" ) ).toBe( false );
	});

	test("the root keeps authored sizes but never its layout context", () => {
		const allows = layoutAllowance( inStates, true );
		expect( allows( "width" ) ).toBe( true );
		expect( allows( "margin-left" ) ).toBe( false );
	});
});

describe("authoredStateSize", () => {
	test("keeps relative and intrinsic sizes", () => {
		expect( authoredStateSize( new Set( [ "100%" ] ) ) ).toBe( "100%" );
		expect( authoredStateSize( new Set( [ "auto" ] ) ) ).toBe( "auto" );
		expect( authoredStateSize( new Set( [ "calc(100% - 8px)" ] ) ) ).toBe( "calc(100% - 8px)" );
	});

	test("falls back to the computed size otherwise", () => {
		expect( authoredStateSize( new Set( [ "120px" ] ) ) ).toBe( null );
		expect( authoredStateSize( new Set( [ "var(--bar)" ] ) ) ).toBe( null );
		expect( authoredStateSize( new Set( [ "50%", "100%" ] ) ) ).toBe( null );
		expect( authoredStateSize( undefined ) ).toBe( null );
	});
});

describe("isStepProperty", () => {
	test("keeps the look properties a step can change, including sizes", () => {
		expect( isStepProperty( "width" ) ).toBe( true );
		expect( isStepProperty( "height" ) ).toBe( true );
		expect( isStepProperty( "background-color" ) ).toBe( true );
		expect( isStepProperty( "display" ) ).toBe( true );
		expect( isStepProperty( "transform" ) ).toBe( true );
	});

	test("drops custom properties, transitions, prefixed and logical properties", () => {
		expect( isStepProperty( "--accent" ) ).toBe( false );
		expect( isStepProperty( "transition" ) ).toBe( false );
		expect( isStepProperty( "-webkit-transform" ) ).toBe( false );
		expect( isStepProperty( "transform-origin" ) ).toBe( false );
		expect( isStepProperty( "perspective-origin" ) ).toBe( false );
		expect( isStepProperty( "block-size" ) ).toBe( false );
		expect( isStepProperty( "margin-inline-start" ) ).toBe( false );
	});
});

describe("hasContent", () => {
	test("reads content like the browser draws it", () => {
		expect( hasContent( new Map( [ [ "content", "\"\"" ] ] ) ) ).toBe( true );
		expect( hasContent( new Map( [ [ "content", "none" ] ] ) ) ).toBe( false );
		expect( hasContent( new Map( [ [ "content", "normal" ] ] ) ) ).toBe( false );
		expect( hasContent( new Map() ) ).toBe( false );
	});
});
