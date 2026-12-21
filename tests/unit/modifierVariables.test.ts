import { expect, test } from "bun:test";
import { withModifierVariables } from "../../src/core/capture/css/modifierVariables";
import type { StyleRule } from "../../src/shared/capture/components";

const rule = ( className: string, pseudoElement: string, declarations: string[] ): StyleRule => ( {
	state: "default",
	className,
	pseudoElement,
	declarations
} );

const barMerge = {
	base: "card__bar",
	modifier: "card__bar--2",
	rules: [ rule( "card__bar--2", "::before", [ "width: 3.3%;" ] ) ],
	baseEntries: new Map( [
		[ "::before|width", "width: 60%;" ],
		[ "::after|width", "width: 40%;" ]
	] ),
	changedEntries: new Map( [
		[ "::before|width", "width: 3.3%;" ],
		[ "::after|width", "width: 96.7%;" ]
	] )
};

const barRules = [
	rule( "card__bar", "", [ "position: absolute;" ] ),
	rule( "card__bar", "::before", [ "width: 60%;" ] ),
	rule( "card__bar", "::after", [ "width: 40%;" ] ),
	rule( "card__bar--2", "::before", [ "width: 3.3%;" ] ),
	rule( "card__bar--2", "::after", [ "width: 96.7%;" ] )
];

test("a value-only modifier becomes a variable and an inline style", () => {
	const { rules, converted, styleOf } = withModifierVariables( barRules, [ barMerge ] );
	expect( converted.has( "card__bar--2" ) ).toBe( true );
	expect( styleOf.get( "card__bar--2" ) ).toBe( "--bar-width: 3.3%" );
	expect( rules.some( ( item ) => item.className === "card__bar--2" ) ).toBe( false );
	const declarations = rules.flatMap( ( item ) => item.declarations );
	expect( declarations ).toContain( "--bar-width: 60%;" );
	expect( declarations ).toContain( "width: var(--bar-width);" );
	expect( declarations ).toContain( "width: calc(100% - var(--bar-width));" );
});

test("a generated name never takes one the page already uses", () => {
	const taken = [ rule( "card__other", "", [ "color: var(--bar-width);" ] ), ...barRules ];
	const { styleOf } = withModifierVariables( taken, [ barMerge ] );
	expect( styleOf.get( "card__bar--2" ) ).toBe( "--bar-width-2: 3.3%" );
});

test("a modifier that adds a property stays a class", () => {
	const adding = { ...barMerge, changedEntries: new Map( [ [ "|color", "color: red;" ] ] ) };
	const { converted } = withModifierVariables( barRules, [ adding ] );
	expect( converted.size ).toBe( 0 );
});

test("separate look-alike groups share a readable variable name", () => {
	const letterMerge = ( base: string, modifier: string, from: string, to: string ) => ( {
		base,
		modifier,
		rules: [ rule( modifier, "", [ `rotate: ${to};` ] ) ],
		baseEntries: new Map( [ [ "|rotate", `rotate: ${from};` ] ] ),
		changedEntries: new Map( [ [ "|rotate", `rotate: ${to};` ] ] )
	} );
	const { rules, styleOf } = withModifierVariables(
		[
			rule( "title__letter", "", [ "rotate: -14deg;" ] ),
			rule( "title__letter--2", "", [ "rotate: -12deg;" ] ),
			rule( "title__letter-7", "", [ "rotate: 3deg;" ] ),
			rule( "title__letter-7--2", "", [ "rotate: 6deg;" ] )
		],
		[
			letterMerge( "title__letter", "title__letter--2", "-14deg", "-12deg" ),
			letterMerge( "title__letter-7", "title__letter-7--2", "3deg", "6deg" )
		]
	);
	expect( styleOf.get( "title__letter-7--2" ) ).toBe( "--letter-rotate: 6deg" );
	expect( rules.find( ( item ) => item.className === "title__letter-7" )?.declarations ).toEqual(
		[ "--letter-rotate: 3deg;", "rotate: var(--letter-rotate);" ]
	);
});

test("a generated name never shadows a variable the page already uses", () => {
	const { styleOf } = withModifierVariables(
		[
			rule( "card__bar", "", [ "width: var(--bar-height);", "height: 4px;" ] ),
			rule( "card__bar--2", "", [ "height: 8px;" ] )
		],
		[ {
			base: "card__bar",
			modifier: "card__bar--2",
			rules: [ rule( "card__bar--2", "", [ "height: 8px;" ] ) ],
			baseEntries: new Map( [ [ "|height", "height: 4px;" ] ] ),
			changedEntries: new Map( [ [ "|height", "height: 8px;" ] ] )
		} ]
	);
	expect( styleOf.get( "card__bar--2" ) ).toBe( "--bar-height-2: 8px" );
});
