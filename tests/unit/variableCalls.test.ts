import { expect, test } from "bun:test";
import { replaceVariables, variableNamesIn } from "../../src/core/styles/variableCalls";

test("variableNamesIn finds nested references and fallbacks", () => {
	expect( variableNamesIn( "0 var(--arc-y, var(--lift, 0px))" ) ).toEqual( [ "--arc-y" ] );
	expect( variableNamesIn( "calc(var(--a) * 2) var(--b)" ) ).toEqual( [ "--a", "--b" ] );
});

test("replaceVariables fills values and falls back when one is empty", () => {
	const values: Record<string, string> = { "--arc-y": "-3.06px" };
	const fill = ( text: string ): string =>
		replaceVariables(
			text,
			( { name, fallback } ) => values[name] ?? ( fallback === null ? "" : fill( fallback ) )
		);
	expect( fill( "0 var(--arc-y, 0px)" ) ).toBe( "0 -3.06px" );
	expect( fill( "var(--arc-angle, var(--tilt, 0deg))" ) ).toBe( "0deg" );
	expect( fill( "rgb(1 2 3)" ) ).toBe( "rgb(1 2 3)" );
});
