import type { Point } from "../overlay/geometry";
import type { Patch, PatchSource } from "./liveSample";
import { createPatchReader, hasInk } from "./liveSample";
import type { PixelEdgesNear, PixelPatch } from "./patchEdges";
import { patchEdges, segmentsNear } from "./patchEdges";

const patchRadius = 28;
const fallbackMs = 100;

const asPixelPatch = ( { image, originX, originY, scale }: Patch ): PixelPatch => ( {
	data: image.data,
	width: image.width,
	height: image.height,
	originX,
	originY,
	scale
} );

const covers = ( { image, originX, originY, scale }: Patch, point: Point, distance: number ) => {
	const x = point.x * scale - originX;
	const y = point.y * scale - originY;
	const margin = distance * scale;
	return x - margin >= 0
		&& y - margin >= 0
		&& x + margin < image.width
		&& y + margin < image.height;
};

export type LiveEdgesRequest = { source: PatchSource; point: Point };

export const createLiveEdges = () => {
	const reader = createPatchReader();
	const lastInked = new WeakMap<Element, { patch: Patch; at: number }>();

	const inkedOrRecent = (
		source: PatchSource,
		read: Patch | null,
		point: Point,
		distance: number
	) => {
		if ( read && hasInk( read.image ) ) {
			lastInked.set( source, { patch: read, at: performance.now() } );
			return read;
		}
		const last = lastInked.get( source );
		const isRecent = last !== undefined && performance.now() - last.at <= fallbackMs;
		return isRecent && covers( last.patch, point, distance ) ? last.patch : null;
	};

	const edgesOf = ( patch: Patch, point: Point, distance: number ): PixelEdgesNear => {
		const edges = patchEdges( asPixelPatch( patch ), point, distance, true );
		return {
			...edges,
			vertical: segmentsNear( edges.vertical, point.x, point.y, distance ),
			horizontal: segmentsNear( edges.horizontal, point.y, point.x, distance )
		};
	};

	const edgesAt = ( requests: LiveEdgesRequest[], distance: number ) => {
		const radius = Math.ceil( patchRadius * ( window.devicePixelRatio || 1 ) );
		const reads = reader.patches(
			requests.map( ( { source, point } ) => ( { source, point, radius } ) )
		);
		return requests.map( ( { source, point }, index ) => {
			const patch = inkedOrRecent( source, reads[index] ?? null, point, distance );
			return patch ? edgesOf( patch, point, distance ) : null;
		} );
	};

	return { edgesAt };
};
