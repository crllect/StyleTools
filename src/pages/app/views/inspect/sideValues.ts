import { roundTo } from "../../../../core/elements/units";
import type { CssSides, Sides } from "../../../../shared/properties";

export type SideValue = { pixels: number; css: string | null; note?: string | null };
export type SideNotes = Partial<Record<"top" | "right" | "bottom" | "left", string>>;

const plainPixels = /^-?\d*\.?\d+px$/;

const isSamePixels = ( css: string, pixels: number ) =>
	plainPixels.test( css ) && roundTo( parseFloat( css ), 2 ) === roundTo( pixels, 2 );

export const differingCss = ( css: string, pixels: number ) =>
	css === "" || isSamePixels( css, pixels ) ? null : css;

const sideValueOf = ( pixels: number, css: string, note: string | undefined ): SideValue => ( {
	pixels,
	css: differingCss( css, pixels ),
	...( note ? { note } : {} )
} );

const isSameValue = ( first: SideValue, second: SideValue ) =>
	first.pixels === second.pixels && first.css === second.css && first.note === second.note;

export const sideValuesOf = (
	used: Sides,
	css: CssSides,
	notes: SideNotes = {}
): SideValue[] => {
	const top = sideValueOf( used.top, css.top, notes.top );
	const right = sideValueOf( used.right, css.right, notes.right );
	const bottom = sideValueOf( used.bottom, css.bottom, notes.bottom );
	const left = sideValueOf( used.left, css.left, notes.left );
	if ( !isSameValue( top, bottom ) || !isSameValue( left, right ) ) {
		return [ top, right, bottom, left ];
	}
	return isSameValue( top, left ) ? [ top ] : [ top, left ];
};
