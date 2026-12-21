import { expect, test } from "bun:test";
import { isGarbledKey } from "../../src/pages/devtools/keyGuard";

const key = ( facts: Partial<Parameters<typeof isGarbledKey>[0]> ) =>
	isGarbledKey( {
		key: "c",
		code: "KeyC",
		keyCode: 67,
		altKey: false,
		ctrlKey: false,
		metaKey: false,
		isComposing: false,
		...facts
	} );

test("real shortcuts pass through to DevTools", () => {
	expect( key( { metaKey: true } ) ).toBe( false );
	expect( key( { key: "c", altKey: true } ) ).toBe( false );
	expect( key( { key: "[", code: "BracketLeft", keyCode: 219, ctrlKey: true } ) ).toBe( false );
});

test("presses without a modifier are never DevTools shortcuts and pass", () => {
	expect( key( { code: "" } ) ).toBe( false );
	expect( key( { key: "Unidentified" } ) ).toBe( false );
});

test("garbled presses with a modifier are dropped", () => {
	expect( key( { key: "Unidentified", metaKey: true } ) ).toBe( true );
	expect( key( { key: "Dead", altKey: true } ) ).toBe( true );
	expect( key( { key: "ˆ", code: "KeyI", altKey: true } ) ).toBe( true );
	expect( key( { code: "", ctrlKey: true } ) ).toBe( true );
	expect( key( { keyCode: 229, metaKey: true } ) ).toBe( true );
	expect( key( { isComposing: true, altKey: true } ) ).toBe( true );
});
