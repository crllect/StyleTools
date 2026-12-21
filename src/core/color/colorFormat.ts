import type { ColorDescription, Rgb } from "../../shared/color/colorProtocol";
import type { ColorFormat } from "../../shared/preferences";
import { sendRequest } from "../../shared/protocol";
import type { ParsedColor } from "./cssColor";
import { formatHsl, formatOklch, formatRgb, toHex } from "./cssColor";

export type DescribeColors = ( colors: Rgb[] ) => Promise<ColorDescription[] | null>;

const describedFormats: readonly ColorFormat[] = [ "hsl", "oklch" ];

const formatDescribed = (
	{ rgb, alpha }: ParsedColor,
	format: ColorFormat,
	description: ColorDescription | undefined
) => {
	if ( format === "rgb" ) return formatRgb( rgb, alpha );
	if ( format === "hsl" && description ) return formatHsl( description.hsl, alpha );
	if ( format === "oklch" && description ) return formatOklch( description.oklch, alpha );
	return toHex( rgb, alpha );
};

export const createColorFormats = ( describeColors: DescribeColors ) => {
	const describe = async ( colors: Rgb[] ) => await describeColors( colors ) ?? [];

	const formatColors = async ( colors: Rgb[], format: ColorFormat ): Promise<string[]> => {
		const descriptions = describedFormats.includes( format ) ? await describe( colors ) : [];
		return colors.map( ( rgb, index ) =>
			formatDescribed( { rgb, alpha: 1 }, format, descriptions[index] )
		);
	};

	const formatColor = async ( color: Rgb, format: ColorFormat ) =>
		( await formatColors( [ color ], format ) )[0] ?? toHex( color );

	const formatEvery = async ( color: ParsedColor ): Promise<Record<ColorFormat, string>> => {
		const [ description ] = await describe( [ color.rgb ] );
		return {
			hex: formatDescribed( color, "hex", description ),
			rgb: formatDescribed( color, "rgb", description ),
			hsl: formatDescribed( color, "hsl", description ),
			oklch: formatDescribed( color, "oklch", description )
		};
	};

	return { formatColors, formatColor, formatEvery };
};

export const { formatColors, formatColor, formatEvery } = createColorFormats( ( colors ) =>
	sendRequest( { type: "describeColors", colors } )
);
