import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { formatColors, formatEvery } from "../../src/core/color/colorFormat";
import { formatHsl, formatOklch, formatRgb, parseCssColor, rgbOfHex, toHex } from "../../src/core/color/cssColor";
import type { ColorDescription, Rgb } from "../../src/shared/color/colorProtocol";
import { colorFormats, effectiveColorFormat } from "../../src/shared/preferences";

const blueDescription: ColorDescription = {
	oklch: { lightness: 0.5612, chroma: 0.21734, hue: 266.123 },
	hsl: { hue: 225, saturation: 100, lightness: 60 }
};

const runtime = globalThis as { chrome?: unknown };
let requests: unknown[] = [];

beforeEach( () => {
	requests = [];
	runtime.chrome = {
		runtime: {
			sendMessage: async ( request: { colors: Rgb[] } ) => {
				requests.push( request );
				return request.colors.map( () => blueDescription );
			}
		}
	};
} );

afterEach( () => {
	delete runtime.chrome;
} );

describe("color formatters", () => {
	test("write opaque colors without an alpha part", () => {
		expect( toHex( [ 51, 102, 255 ] ) ).toBe( "#3366ff" );
		expect( formatRgb( [ 51, 102, 255 ] ) ).toBe( "rgb(51 102 255)" );
		expect( formatHsl( blueDescription.hsl ) ).toBe( "hsl(225 100% 60%)" );
		expect( formatOklch( blueDescription.oklch ) ).toBe( "oklch(56.12% 0.2173 266.12)" );
	});

	test("add alpha only below 1", () => {
		expect( toHex( [ 51, 102, 255 ], 0.5 ) ).toBe( "#3366ff80" );
		expect( formatRgb( [ 51, 102, 255 ], 0.5 ) ).toBe( "rgb(51 102 255 / 50%)" );
		expect( formatHsl( blueDescription.hsl, 0.25 ) ).toBe( "hsl(225 100% 60% / 25%)" );
		expect( formatOklch( blueDescription.oklch, 0.502 ) ).toBe(
			"oklch(56.12% 0.2173 266.12 / 50.2%)"
		);
	});

	test("read hex back into channels", () => {
		expect( rgbOfHex( "#3366ff" ) ).toEqual( [ 51, 102, 255 ] );
		expect( rgbOfHex( "#E11D48" ) ).toEqual( [ 225, 29, 72 ] );
	});
});

describe("effectiveColorFormat", () => {
	test("uses the session override when one is set", () => {
		for ( const override of colorFormats ) {
			expect( effectiveColorFormat( "hex", override ) ).toBe( override );
		}
	});

	test("falls back to the saved default without an override", () => {
		for ( const saved of colorFormats ) {
			expect( effectiveColorFormat( saved, null ) ).toBe( saved );
		}
	});
});

describe("parseCssColor", () => {
	test("rejects values that depend on the element", () => {
		for (
			const value of [
				"inherit",
				"initial",
				"unset",
				"revert",
				"revert-layer",
				"currentColor",
				" currentcolor ",
				"var(--brand)",
				"color-mix(in srgb, var(--a), red)"
			]
		) {
			expect( parseCssColor( value ) ).toBeNull();
		}
	});

	test("reads the computed rgb syntax without painting", () => {
		expect( parseCssColor( "rgba(1, 2, 3, 0.5)" ) ).toEqual( { rgb: [ 1, 2, 3 ], alpha: 0.5 } );
		expect( parseCssColor( "rgb(1, 2, 3)" ) ).toEqual( { rgb: [ 1, 2, 3 ], alpha: 1 } );
		expect( parseCssColor( "#3366ff" ) ).toEqual( { rgb: [ 51, 102, 255 ], alpha: 1 } );
	});

	test("takes a translucent color's channels from the canvas serialization, not its lossy pixels", () => {
		const scope = globalThis as { CSS?: unknown; OffscreenCanvas?: unknown };
		const serializations: Record<string, string> = {
			"#000": "#000000",
			"#fff": "#ffffff",
			"#3366ff80": "rgba(51, 102, 255, 0.5)"
		};
		const context = {
			serialized: "#000000",
			get fillStyle () {
				return this.serialized;
			},
			set fillStyle ( value: string ) {
				this.serialized = serializations[value] ?? this.serialized;
			},
			clearRect: () => {},
			fillRect: () => {},
			getImageData: () => ( { data: [ 52, 102, 255, 128 ] } )
		};
		scope.CSS = { supports: () => true };
		scope.OffscreenCanvas = class {
			getContext = () => context;
		};
		try {
			expect( parseCssColor( "#3366ff80" ) ).toEqual( { rgb: [ 51, 102, 255 ], alpha: 0.5 } );
			expect( parseCssColor( "notacolor" ) ).toBeNull();
		} finally {
			delete scope.CSS;
			delete scope.OffscreenCanvas;
		}
	});
});

describe("formatColors", () => {
	test("hex and rgb need no engine", async () => {
		expect( await formatColors( [ [ 0, 0, 0 ], [ 255, 255, 255 ] ], "hex" ) ).toEqual( [
			"#000000",
			"#ffffff"
		] );
		expect( await formatColors( [ [ 0, 0, 0 ] ], "rgb" ) ).toEqual( [ "rgb(0 0 0)" ] );
		expect( requests ).toEqual( [] );
	});

	test("hsl and oklch ask the engine once", async () => {
		expect( await formatColors( [ [ 51, 102, 255 ], [ 51, 102, 255 ] ], "oklch" ) ).toEqual( [
			"oklch(56.12% 0.2173 266.12)",
			"oklch(56.12% 0.2173 266.12)"
		] );
		expect( requests ).toHaveLength( 1 );
	});

	test("fall back to hex when the engine doesn't answer", async () => {
		runtime.chrome = { runtime: { sendMessage: async () => undefined } };
		expect( await formatColors( [ [ 51, 102, 255 ] ], "hsl" ) ).toEqual( [ "#3366ff" ] );
	});
});

describe("formatEvery", () => {
	test("gives every format from one engine call, keeping alpha", async () => {
		expect( await formatEvery( { rgb: [ 51, 102, 255 ], alpha: 0.5 } ) ).toEqual( {
			hex: "#3366ff80",
			rgb: "rgb(51 102 255 / 50%)",
			hsl: "hsl(225 100% 60% / 50%)",
			oklch: "oklch(56.12% 0.2173 266.12 / 50%)"
		} );
		expect( requests ).toHaveLength( 1 );
	});
});
