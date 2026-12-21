import type { PixelEdges } from "../../shared/color/pixels";
import { segmentKinds, valuesPerSegment } from "../../shared/color/pixels";
import { sendRequest } from "../../shared/protocol";
import type { Point, Rect } from "../overlay/geometry";
import type { PixelEdgesNear, PixelPatch, PixelSegment } from "./patchEdges";
import { segmentsNear } from "./patchEdges";

export type {
	PixelEdgesNear,
	PixelSegment
};

export type StraightEdges = Pick<PixelEdgesNear, "vertical" | "horizontal">;

type Tile = {
	takenAt: number;
	scrollX: number;
	scrollY: number;
	viewportWidth: number;
	viewportHeight: number;
	scale: number;
	pixelRatio: number;
	image: ImageData | null;
	isStale: boolean;
	vertical: Map<number, PixelSegment[]>;
	horizontal: Map<number, PixelSegment[]>;
};

type Snapshot = Tile & { image: ImageData };

type Shot = {
	image: ImageData;
	covered: Rect[];
	scrollX: number;
	scrollY: number;
	viewportWidth: number;
	viewportHeight: number;
	scale: number;
};

export type ViewportShot = { image: ImageData; scale: number };

export type PixelSource = ReturnType<typeof createPixelSource>;

const minimumCaptureGapMs = 600;
const frameWaitMs = 100;
const captureAttempts = 3;
const aspectTolerance = 0.01;
const maxTiles = 6;
const tileMaxAgeMs = 60_000;

const matchesViewport = ( image: ImageData, width: number, height: number ) =>
	Math.abs( ( image.width / width ) / ( image.height / height ) - 1 ) <= aspectTolerance;

const nextFrame = () =>
	new Promise<void>( ( resolve ) => {
		const timer = setTimeout( resolve, frameWaitMs );
		requestAnimationFrame( () => {
			clearTimeout( timer );
			resolve();
		} );
	} );

const decodeDataUrl = async ( dataUrl: string ) => {
	const [ header = "", base64 = "" ] = dataUrl.split( "," );
	const type = /data:([^;]+)/.exec( header )?.[1] ?? "image/png";
	const bytes = Uint8Array.from( atob( base64 ), ( character ) => character.charCodeAt( 0 ) );
	const bitmap = await createImageBitmap( new Blob( [ bytes ], { type } ) );
	const canvas = new OffscreenCanvas( bitmap.width, bitmap.height );
	const context = canvas.getContext( "2d" );
	if ( !context ) throw new Error( "No 2D context for pixels" );
	context.drawImage( bitmap, 0, 0 );
	return context.getImageData( 0, 0, bitmap.width, bitmap.height );
};

const bucket = ( segments: Map<number, PixelSegment[]>, segment: PixelSegment ) => {
	const key = Math.round( segment.position );
	segments.set( key, [ ...segments.get( key ) ?? [], segment ] );
};

type Span = { from: number; to: number };

type Cover = { across: Span; along: Span };

const coverMargin = 1;

const spanOf = ( start: number, length: number ): Span => ( {
	from: start - coverMargin,
	to: start + length + coverMargin
} );

const coversFor = ( covered: Rect[] ) => ( {
	vertical: covered.map( ( rect ): Cover => ( {
		across: spanOf( rect.left, rect.width ),
		along: spanOf( rect.top, rect.height )
	} ) ),
	horizontal: covered.map( ( rect ): Cover => ( {
		across: spanOf( rect.top, rect.height ),
		along: spanOf( rect.left, rect.width )
	} ) )
} );

const piecesOutside = ( segment: PixelSegment, covers: Cover[] ) =>
	covers.reduce<PixelSegment[]>(
		( pieces, { across, along } ) =>
			pieces.flatMap( ( piece ) => {
				const crosses = piece.position >= across.from && piece.position <= across.to;
				const overlaps = piece.end > along.from && piece.start < along.to;
				if ( !crosses || !overlaps ) return [ piece ];
				return [
					{ ...piece, end: Math.min( piece.end, along.from ) },
					{ ...piece, start: Math.max( piece.start, along.to ) }
				]
					.filter( ( part ) => part.end > part.start );
			} ),
		[ segment ]
	);

const indexEdges = ( edges: PixelEdges | null, scale: number, covered: Rect[] ) => {
	const vertical = new Map<number, PixelSegment[]>();
	const horizontal = new Map<number, PixelSegment[]>();
	const covers = coversFor( covered );
	const values = edges?.segments ?? [];
	for ( let index = 0; index + valuesPerSegment <= values.length; index += valuesPerSegment ) {
		const [ kind = 0, position = 0, start = 0, end = 0 ] = values.slice(
			index,
			index + valuesPerSegment
		);
		const segment = { position: position / scale, start: start / scale, end: end / scale };
		const orientation = segmentKinds[kind] ?? "vertical";
		for ( const piece of piecesOutside( segment, covers[orientation] ) ) {
			bucket( orientation === "vertical" ? vertical : horizontal, piece );
		}
	}
	return { vertical, horizontal };
};

const hexOf = ( red: number, green: number, blue: number ) =>
	`#${
		[ red, green, blue ].map( ( channel ) => channel.toString( 16 ).padStart( 2, "0" ) ).join(
			""
		)
	}`
		.toUpperCase();

const blobToDataUrl = ( blob: Blob ) =>
	new Promise<string>( ( resolve, reject ) => {
		const reader = new FileReader();
		reader.addEventListener( "load", () => resolve( String( reader.result ) ) );
		reader.addEventListener( "error", () => reject( reader.error ) );
		reader.readAsDataURL( blob );
	} );

const deviceRectOf = ( rect: Rect, scale: number, image: ImageData ) => {
	const left = Math.max( 0, Math.floor( rect.left * scale ) - 1 );
	const top = Math.max( 0, Math.floor( rect.top * scale ) - 1 );
	const right = Math.min( image.width, Math.ceil( ( rect.left + rect.width ) * scale ) + 1 );
	const bottom = Math.min( image.height, Math.ceil( ( rect.top + rect.height ) * scale ) + 1 );
	return { left, top, width: Math.max( 0, right - left ), height: Math.max( 0, bottom - top ) };
};

const patchUp = (
	image: ImageData,
	covered: Rect[],
	scale: number,
	previous: ImageData | null
) => {
	for ( const rect of covered ) {
		const area = deviceRectOf( rect, scale, image );
		for ( let row = area.top; row < area.top + area.height; row++ ) {
			const from = ( row * image.width + area.left ) * 4;
			const to = from + area.width * 4;
			if ( previous ) image.data.set( previous.data.subarray( from, to ), from );
			else image.data.fill( 0, from, to );
		}
	}
};

const isSameView = ( tile: Tile, scrollX: number, scrollY: number, scale: number ) =>
	tile.scrollX === scrollX
	&& tile.scrollY === scrollY
	&& tile.viewportWidth === window.innerWidth
	&& tile.viewportHeight === window.innerHeight
	&& tile.scale === scale;

export const createPixelSource = (
	setUiHidden: ( hidden: boolean ) => void,
	coveredRects: () => Rect[]
) => {
	let tiles: Tile[] = [];
	let pending: Promise<Snapshot | null> | null = null;
	let lastCaptureAt = 0;
	let uiHolds = 0;

	const isCurrent = ( tile: Tile ) =>
		tile.viewportWidth === window.innerWidth
		&& tile.viewportHeight === window.innerHeight
		&& tile.pixelRatio === window.devicePixelRatio
		&& Date.now() - tile.takenAt <= tileMaxAgeMs;

	const currentTiles = () => {
		const kept = tiles.filter( isCurrent );
		if ( kept.length !== tiles.length ) tiles = kept;
		return tiles;
	};

	const newest = (): Snapshot | null => {
		const tile = currentTiles()[0];
		return tile?.image ? { ...tile, image: tile.image } : null;
	};

	const add = ( tile: Tile ) => {
		tiles = [ tile, ...currentTiles().map( ( older ) => ( { ...older, image: null } ) ) ]
			.slice( 0, maxTiles );
	};

	const whileCovering = async <Result>( work: Promise<Result> ) => {
		const covered = new Map<string, Rect>();
		const record = () => {
			for ( const rect of coveredRects() ) {
				covered.set( `${rect.left},${rect.top},${rect.width},${rect.height}`, rect );
			}
		};
		let frame = 0;
		const watch = () => {
			record();
			frame = requestAnimationFrame( watch );
		};
		watch();
		const result = await work.finally( () => cancelAnimationFrame( frame ) );
		record();
		return { result, covered: [ ...covered.values() ] };
	};

	const hideUi = () => {
		uiHolds += 1;
		if ( uiHolds === 1 ) setUiHidden( true );
	};

	const showUi = () => {
		uiHolds -= 1;
		if ( uiHolds === 0 ) setUiHidden( false );
	};

	const withUiHidden = async <Result>( work: () => Promise<Result> ) => {
		hideUi();
		try {
			return await work();
		} finally {
			showUi();
		}
	};

	const shoot = async ( attemptsLeft = captureAttempts ): Promise<Shot | null> => {
		const waitMs = lastCaptureAt + minimumCaptureGapMs - Date.now();
		if ( waitMs > 0 ) await new Promise( ( resolve ) => setTimeout( resolve, waitMs ) );
		hideUi();
		await nextFrame();
		await nextFrame();
		const { scrollX, scrollY, innerWidth, innerHeight } = window;
		const { result: shot, covered } = await whileCovering(
			sendRequest( { type: "capturePixels" } ).finally( showUi )
		);
		lastCaptureAt = Date.now();
		if ( !shot ) return null;
		const image = await decodeDataUrl( shot.image );
		if (
			!matchesViewport( image, innerWidth, innerHeight )
			|| window.innerWidth !== innerWidth
			|| window.innerHeight !== innerHeight
		) {
			return attemptsLeft > 1 ? shoot( attemptsLeft - 1 ) : null;
		}
		return {
			image,
			covered,
			scrollX,
			scrollY,
			viewportWidth: innerWidth,
			viewportHeight: innerHeight,
			scale: image.width / innerWidth
		};
	};

	const shootViewport = async (): Promise<ViewportShot | null> => {
		await pending;
		const shot = await shoot();
		if ( !shot ) return null;
		patchUp( shot.image, shot.covered, shot.scale, null );
		return { image: shot.image, scale: shot.scale };
	};

	const take = async (): Promise<Snapshot | null> => {
		const shot = await shoot();
		if ( !shot ) return null;
		const { image, covered, scrollX, scrollY, viewportWidth, viewportHeight, scale } = shot;
		const previous = newest();
		const previousImage = previous
				&& isSameView( previous, scrollX, scrollY, scale )
				&& previous.image.width === image.width
			? previous.image
			: null;
		patchUp( image, covered, scale, previousImage );
		const edges = await sendRequest( { type: "pixelEdges" } );
		const snapshot: Snapshot = {
			takenAt: Date.now(),
			scrollX,
			scrollY,
			viewportWidth,
			viewportHeight,
			scale,
			pixelRatio: window.devicePixelRatio,
			image,
			isStale: false,
			...indexEdges( edges, scale, covered )
		};
		add( snapshot );
		return snapshot;
	};

	const refresh = () => {
		pending ??= take().catch( () => null ).finally( () => pending = null );
		return pending;
	};

	const isFresh = ( maxAgeMs: number ) => {
		const snapshot = newest();
		return snapshot !== null
			&& !snapshot.isStale
			&& snapshot.scrollX === window.scrollX
			&& snapshot.scrollY === window.scrollY
			&& Date.now() - snapshot.takenAt <= maxAgeMs;
	};

	const ensure = async (
		maxAgeMs: number
	) => ( isFresh( maxAgeMs ) ? newest() : await refresh() );

	const offset = ( tile: Tile ) => ( {
		x: window.scrollX - tile.scrollX,
		y: window.scrollY - tile.scrollY
	} );

	const contains = ( tile: Tile, { x, y }: Point ) => {
		const shift = offset( tile );
		const inTileX = x + shift.x;
		const inTileY = y + shift.y;
		return inTileX >= 0
			&& inTileY >= 0
			&& inTileX < tile.viewportWidth
			&& inTileY < tile.viewportHeight;
	};

	const tileAt = ( point: Point ) => currentTiles().find( ( tile ) => contains( tile, point ) );

	const near = (
		segments: Map<number, PixelSegment[]>,
		position: number,
		along: number,
		distance: number
	) => {
		const found: PixelSegment[] = [];
		for (
			let key = Math.floor( position - distance );
			key <= Math.ceil( position + distance );
			key++
		) {
			found.push( ...segmentsNear( segments.get( key ) ?? [], position, along, distance ) );
		}
		return found;
	};

	const edgesNear = ( point: Point, distance: number ): StraightEdges => {
		const tile = tileAt( point );
		if ( !tile ) return { vertical: [], horizontal: [] };
		const shift = offset( tile );
		const toViewport = ( segment: PixelSegment, along: number, across: number ) => ( {
			position: segment.position - across,
			start: segment.start - along,
			end: segment.end - along
		} );
		const pointX = point.x + shift.x;
		const pointY = point.y + shift.y;
		return {
			vertical: near( tile.vertical, pointX, pointY, distance ).map( ( segment ) =>
				toViewport( segment, shift.y, shift.x )
			),
			horizontal: near( tile.horizontal, pointY, pointX, distance ).map( ( segment ) =>
				toViewport( segment, shift.x, shift.y )
			)
		};
	};

	const devicePixelAt = ( current: Snapshot, { x, y }: Point ) => {
		const shift = offset( current );
		return {
			x: Math.floor( ( x + shift.x ) * current.scale ),
			y: Math.floor( ( y + shift.y ) * current.scale )
		};
	};

	const colorOfDevicePixel = ( current: Snapshot, x: number, y: number ) => {
		const { width, height, data } = current.image;
		if ( x < 0 || y < 0 || x >= width || y >= height ) return null;
		const index = ( y * width + x ) * 4;
		if ( ( data[index + 3] ?? 0 ) === 0 ) return null;
		return hexOf( data[index] ?? 0, data[index + 1] ?? 0, data[index + 2] ?? 0 );
	};

	const colorAt = ( point: Point ) => {
		const snapshot = newest();
		if ( !snapshot ) return null;
		const { x, y } = devicePixelAt( snapshot, point );
		return colorOfDevicePixel( snapshot, x, y );
	};

	const gridAround = ( point: Point, radius: number ) => {
		const current = newest();
		if ( !current ) return null;
		const center = devicePixelAt( current, point );
		return Array.from(
			{ length: radius * 2 + 1 },
			( _row, row ) =>
				Array.from( { length: radius * 2 + 1 }, ( _column, column ) =>
					colorOfDevicePixel(
						current,
						center.x + column - radius,
						center.y + row - radius
					) )
		);
	};

	const patchAround = ( point: Point, radius: number ): PixelPatch | null => {
		const current = newest();
		if ( !current || !contains( current, point ) ) return null;
		const { image, scale } = current;
		const center = devicePixelAt( current, point );
		const size = radius * 2 + 1;
		const data = new Uint8ClampedArray( size * size * 4 );
		for ( let row = 0; row < size; row++ ) {
			const sourceY = center.y - radius + row;
			if ( sourceY < 0 || sourceY >= image.height ) continue;
			const firstX = Math.max( 0, center.x - radius );
			const lastX = Math.min( image.width, center.x + radius + 1 );
			if ( lastX <= firstX ) continue;
			const from = ( sourceY * image.width + firstX ) * 4;
			data.set(
				image.data.subarray( from, from + ( lastX - firstX ) * 4 ),
				( row * size + firstX - ( center.x - radius ) ) * 4
			);
		}
		const shift = offset( current );
		return {
			data,
			width: size,
			height: size,
			originX: center.x - radius - shift.x * scale,
			originY: center.y - radius - shift.y * scale,
			scale
		};
	};

	const crop = async (
		rect: Rect,
		maxSide = Number.POSITIVE_INFINITY,
		encoding: ImageEncodeOptions = { type: "image/png" }
	) => {
		const current = newest();
		if ( !current ) return null;
		const shift = offset( current );
		const left = Math.round( ( rect.left + shift.x ) * current.scale );
		const top = Math.round( ( rect.top + shift.y ) * current.scale );
		const width = Math.max( 1, Math.round( rect.width * current.scale ) );
		const height = Math.max( 1, Math.round( rect.height * current.scale ) );
		const shrink = Math.min( 1, maxSide / Math.max( width, height ) );
		const source = new OffscreenCanvas( current.image.width, current.image.height );
		source.getContext( "2d" )?.putImageData( current.image, 0, 0 );
		const target = new OffscreenCanvas(
			Math.max( 1, Math.round( width * shrink ) ),
			Math.max( 1, Math.round( height * shrink ) )
		);
		target.getContext( "2d" )?.drawImage(
			source,
			left,
			top,
			width,
			height,
			0,
			0,
			target.width,
			target.height
		);
		return blobToDataUrl( await target.convertToBlob( encoding ) );
	};

	const invalidate = () => {
		const [ latest ] = currentTiles();
		tiles = latest ? [ { ...latest, isStale: true } ] : [];
	};

	return {
		refresh,
		ensure,
		isFresh,
		edgesNear,
		colorAt,
		gridAround,
		patchAround,
		crop,
		shootViewport,
		withUiHidden,
		invalidate,
		scale: () => newest()?.scale ?? ( window.devicePixelRatio || 1 ),
		hasSnapshot: () => newest() !== null,
		forget: () => {
			tiles = [];
		}
	};
};
