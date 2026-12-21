export const lengthUnits = [ "px", "rem", "em" ] as const;

export type LengthUnit = typeof lengthUnits[number];

export const fontSizeOf = ( element: Element ) =>
	parseFloat( getComputedStyle( element ).fontSize );

export const rootFontSize = () => fontSizeOf( document.documentElement );

export const roundTo = ( value: number, decimals: number ) => {
	const scale = 10 ** decimals;
	return Math.round( value * scale ) / scale;
};

export type FontBases = { root: number; element: number };

export const formatLengthIn = ( pixels: number, unit: LengthUnit, bases: FontBases ) => {
	if ( unit === "px" ) return `${roundTo( pixels, 2 )}px`;
	const base = unit === "rem" ? bases.root : bases.element;
	return `${roundTo( pixels / base, 3 )}${unit}`;
};

export const formatLength = ( pixels: number, unit: LengthUnit, emBase = rootFontSize() ) =>
	formatLengthIn( pixels, unit, { root: rootFontSize(), element: emBase } );
