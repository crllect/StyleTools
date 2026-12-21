import type { ColorDescription, Rgb } from "../../shared/color/colorProtocol";
import { roundTo } from "../elements/units";

export type ParsedColor = { rgb: Rgb; alpha: number };

const legacyRgbSyntax = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/;
const opaqueHexSyntax = /^#[\da-f]{6}$/;
const contextDependentKeywords = [
	"inherit",
	"initial",
	"unset",
	"revert",
	"revert-layer",
	"currentcolor"
];
let scratchContext: OffscreenCanvasRenderingContext2D | null = null;

const acceptsFill = ( context: OffscreenCanvasRenderingContext2D, cssColor: string ) => {
	context.fillStyle = "#000";
	context.fillStyle = cssColor;
	const overBlack = context.fillStyle;
	context.fillStyle = "#fff";
	context.fillStyle = cssColor;
	return context.fillStyle === overBlack;
};

export const rgbOfHex = ( hex: string ): Rgb => [
	parseInt( hex.slice( 1, 3 ), 16 ),
	parseInt( hex.slice( 3, 5 ), 16 ),
	parseInt( hex.slice( 5, 7 ), 16 )
];

const parseSerializedColor = ( cssColor: string ): ParsedColor | null => {
	if ( opaqueHexSyntax.test( cssColor ) ) return { rgb: rgbOfHex( cssColor ), alpha: 1 };
	const legacy = legacyRgbSyntax.exec( cssColor );
	return legacy
		? {
			rgb: [ Number( legacy[1] ), Number( legacy[2] ), Number( legacy[3] ) ],
			alpha: legacy[4] === undefined ? 1 : Number( legacy[4] )
		}
		: null;
};

const paintAndRead = ( cssColor: string ): ParsedColor | null => {
	scratchContext ??= new OffscreenCanvas( 1, 1 ).getContext( "2d", { willReadFrequently: true } );
	if ( !scratchContext || !acceptsFill( scratchContext, cssColor ) ) return null;
	const serialized = scratchContext.fillStyle;
	const exact = typeof serialized === "string" ? parseSerializedColor( serialized ) : null;
	if ( exact ) return exact;
	scratchContext.clearRect( 0, 0, 1, 1 );
	scratchContext.fillRect( 0, 0, 1, 1 );
	const [ red = 0, green = 0, blue = 0, alpha = 0 ] =
		scratchContext.getImageData( 0, 0, 1, 1 ).data;
	return { rgb: [ red, green, blue ], alpha: alpha / 255 };
};

const dependsOnContext = ( cssColor: string ) => {
	const normalized = cssColor.trim().toLowerCase();
	return contextDependentKeywords.includes( normalized ) || normalized.includes( "var(" );
};

export const parseCssColor = ( cssColor: string ): ParsedColor | null => {
	const serialized = parseSerializedColor( cssColor );
	if ( serialized ) return serialized;
	if ( dependsOnContext( cssColor ) ) return null;
	return CSS.supports( "color", cssColor ) ? paintAndRead( cssColor ) : null;
};

const hexPair = ( value: number ) => Math.round( value ).toString( 16 ).padStart( 2, "0" );

const alphaSuffix = ( alpha: number ) => alpha < 1 ? ` / ${roundTo( alpha * 100, 1 )}%` : "";

export const toHex = ( rgb: Rgb, alpha = 1 ) =>
	`#${rgb.map( hexPair ).join( "" )}${alpha < 1 ? hexPair( alpha * 255 ) : ""}`;

export const formatRgb = ( [ red, green, blue ]: Rgb, alpha = 1 ) =>
	`rgb(${red} ${green} ${blue}${alphaSuffix( alpha )})`;

export const formatHsl = (
	{ hue, saturation, lightness }: ColorDescription["hsl"],
	alpha = 1
) => `hsl(${roundTo( hue, 1 )} ${roundTo( saturation, 1 )}% ${roundTo( lightness, 1 )}%${
	alphaSuffix( alpha )
})`;

export const formatOklch = ( { lightness, chroma, hue }: ColorDescription["oklch"], alpha = 1 ) =>
	`oklch(${roundTo( lightness * 100, 2 )}% ${roundTo( chroma, 4 )} ${roundTo( hue, 2 )}${
		alphaSuffix( alpha )
	})`;
