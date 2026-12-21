export type Point = { x: number; y: number };

export type Rect = { left: number; top: number; width: number; height: number };

export const toDocumentPoint = ( viewportPoint: Point ): Point => ( {
	x: viewportPoint.x + window.scrollX,
	y: viewportPoint.y + window.scrollY
} );

export const toViewportPoint = ( documentPoint: Point ): Point => ( {
	x: documentPoint.x - window.scrollX,
	y: documentPoint.y - window.scrollY
} );

export const rectBetween = ( first: Point, second: Point ): Rect => ( {
	left: Math.min( first.x, second.x ),
	top: Math.min( first.y, second.y ),
	width: Math.abs( second.x - first.x ),
	height: Math.abs( second.y - first.y )
} );

export const distanceBetween = ( first: Point, second: Point ) =>
	Math.hypot( second.x - first.x, second.y - first.y );
