export const maxShotSide = 16_384;

export type ShotTile = { sourceTop: number; targetTop: number; rows: number };

export type FixedAnchor = "backdrop" | "top" | "bottom";

type Size = { width: number; height: number };

type Box = { top: number; width: number; height: number };

const backdropShare = 0.9;

export const scrollStopsOf = (
	documentHeight: number,
	viewportHeight: number,
	maxHeight: number
) => {
	if ( viewportHeight < 1 ) return [ 0 ];
	const shotHeight = Math.min( documentHeight, maxHeight );
	const lastStop = Math.max( 0, documentHeight - viewportHeight );
	const stops = new Set<number>();
	for ( let top = 0; top < shotHeight; top += viewportHeight ) {
		stops.add( Math.min( top, lastStop ) );
	}
	return stops.size > 0 ? [ ...stops ] : [ 0 ];
};

export const tileOf = (
	{ top, rows, covered, limit }: { top: number; rows: number; covered: number; limit: number }
): ShotTile | null => {
	const sourceTop = Math.max( 0, covered - top );
	const targetTop = top + sourceTop;
	const count = Math.min( top + rows, limit ) - targetTop;
	return count > 0 ? { sourceTop, targetTop, rows: count } : null;
};

export const anchorOf = ( box: Box, viewport: Size ): FixedAnchor => {
	if (
		box.width >= viewport.width * backdropShare && box.height >= viewport.height * backdropShare
	) {
		return "backdrop";
	}
	return box.top + box.height / 2 > viewport.height / 2 ? "bottom" : "top";
};

export const isShownInTile = ( anchor: FixedAnchor, index: number, count: number ) => {
	if ( anchor === "backdrop" || count === 1 ) return true;
	return anchor === "top" ? index === 0 : index === count - 1;
};

export const hasMovedWithScroll = ( before: number, after: number ) =>
	Math.abs( before - after ) >= 0.5;
