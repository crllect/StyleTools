import { pageElementAt } from "../input/pageInput";
import type { Point } from "../overlay/geometry";
import { createLiveEdges } from "./liveEdges";
import type { PatchSource } from "./liveSample";
import { isLiveSource, isPatchSource } from "./liveSample";
import type { PixelEdgesNear } from "./patchEdges";
import { noPixelEdges, patchEdges } from "./patchEdges";
import type { PixelSource } from "./pixels";

const pixelSurfaceTags = [
	"canvas",
	"img",
	"video",
	"svg",
	"iframe",
	"frame",
	"embed",
	"object",
	"picture"
];
const offscreenSelector = "canvas, video, img";
const maxOffscreenSurfaces = 200;

export const isPixelSurface = ( element: Element | null ) => {
	if ( !element ) return false;
	if ( pixelSurfaceTags.includes( element.localName ) || element.closest( "svg" ) ) return true;
	return getComputedStyle( element ).backgroundImage !== "none";
};

const isInViewport = ( { x, y }: Point ) =>
	x >= 0 && y >= 0 && x < window.innerWidth && y < window.innerHeight;

const containsPoint = ( element: Element, { x, y }: Point ) => {
	const rect = element.getBoundingClientRect();
	return x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom;
};

type SurfacePlan = { point: Point; source: PatchSource | null; hasSurface: boolean };

export const createPixelSurfaces = ( host: HTMLElement, pixels: PixelSource ) => {
	const liveEdges = createLiveEdges();
	let offscreenSurfaces: Element[] | null = null;

	const offscreenSurfaceAt = ( point: Point ) => {
		offscreenSurfaces ??= [ ...document.querySelectorAll( offscreenSelector ) ].slice(
			0,
			maxOffscreenSurfaces
		);
		return offscreenSurfaces.find( ( element ) => containsPoint( element, point ) ) ?? null;
	};

	const fromSnapshot = ( point: Point, distance: number ): PixelEdgesNear => {
		const straight = pixels.edgesNear( point, distance );
		const patch = pixels.patchAround( point, Math.ceil( ( distance + 1 ) * pixels.scale() ) );
		return {
			...( patch ? patchEdges( patch, point, distance, false ) : noPixelEdges ),
			...straight
		};
	};

	const planOf = ( point: Point ): SurfacePlan => {
		if ( isInViewport( point ) ) {
			const element = pageElementAt( host, point.x, point.y );
			if ( !isPixelSurface( element ) ) return { point, source: null, hasSurface: false };
			return { point, source: isLiveSource( element ) ? element : null, hasSurface: true };
		}
		const element = offscreenSurfaceAt( point );
		return {
			point,
			source: isPatchSource( element ) ? element : null,
			hasSurface: element !== null
		};
	};

	const edgesNear = ( points: Point[], distance: number ): PixelEdgesNear[] => {
		const plans = points.map( planOf );
		const live = liveEdges.edgesAt(
			plans.flatMap( ( { source, point } ) => ( source ? [ { source, point } ] : [] ) ),
			distance
		);
		let next = 0;
		return plans.map( ( { source, point, hasSurface } ) => {
			const fromLive = source ? live[next++] ?? null : null;
			if ( fromLive ) return fromLive;
			return hasSurface ? fromSnapshot( point, distance ) : noPixelEdges;
		} );
	};

	return {
		edgesNear,
		forgetOffscreen: () => {
			offscreenSurfaces = null;
		}
	};
};
