import type { Point, Rect } from "../overlay/geometry";

type LiveSource = HTMLVideoElement | HTMLCanvasElement;

export type PatchSource = LiveSource | HTMLImageElement;

export type Patch = { image: ImageData; originX: number; originY: number; scale: number };

const minimumVideoReadyState = 2;

export const isLiveSource = ( element: Element | null ): element is LiveSource =>
	element instanceof HTMLVideoElement || element instanceof HTMLCanvasElement;

export const isPatchSource = ( element: Element | null ): element is PatchSource =>
	isLiveSource( element ) || element instanceof HTMLImageElement;

const intrinsicSizeOf = ( source: PatchSource ) => {
	if ( source instanceof HTMLVideoElement ) {
		return { width: source.videoWidth, height: source.videoHeight };
	}
	if ( source instanceof HTMLImageElement ) {
		return { width: source.naturalWidth, height: source.naturalHeight };
	}
	return { width: source.width, height: source.height };
};

const isReady = ( source: PatchSource ) => {
	if ( source instanceof HTMLVideoElement ) return source.readyState >= minimumVideoReadyState;
	if ( source instanceof HTMLImageElement ) return source.complete;
	return true;
};

const contentBoxOf = ( source: PatchSource ): Rect => {
	const rect = source.getBoundingClientRect();
	const style = getComputedStyle( source );
	const edge = ( name: string ) => parseFloat( style.getPropertyValue( name ) ) || 0;
	const left = rect.left + edge( "border-left-width" ) + edge( "padding-left" );
	const top = rect.top + edge( "border-top-width" ) + edge( "padding-top" );
	return {
		left,
		top,
		width: rect.right - edge( "border-right-width" ) - edge( "padding-right" ) - left,
		height: rect.bottom - edge( "border-bottom-width" ) - edge( "padding-bottom" ) - top
	};
};

const positionFraction = ( value: string | undefined ) => {
	if ( value?.endsWith( "%" ) ) return ( parseFloat( value ) || 0 ) / 100;
	if ( value === "left" || value === "top" ) return 0;
	if ( value === "right" || value === "bottom" ) return 1;
	return 0.5;
};

const drawnBoxOf = ( source: PatchSource, intrinsic: { width: number; height: number } ): Rect => {
	const box = contentBoxOf( source );
	const style = getComputedStyle( source );
	const fit = style.objectFit;
	if ( fit === "fill" || intrinsic.width === 0 || intrinsic.height === 0 ) return box;
	const containScale = Math.min( box.width / intrinsic.width, box.height / intrinsic.height );
	const coverScale = Math.max( box.width / intrinsic.width, box.height / intrinsic.height );
	const scale = fit === "cover"
		? coverScale
		: fit === "none"
		? 1
		: fit === "scale-down"
		? Math.min( 1, containScale )
		: containScale;
	const width = intrinsic.width * scale;
	const height = intrinsic.height * scale;
	const [ horizontal, vertical ] = style.objectPosition.split( " " );
	return {
		left: box.left + ( box.width - width ) * positionFraction( horizontal ),
		top: box.top + ( box.height - height ) * positionFraction( vertical ),
		width,
		height
	};
};

const hexOf = ( red: number, green: number, blue: number ) =>
	`#${
		[ red, green, blue ].map( ( channel ) => channel.toString( 16 ).padStart( 2, "0" ) ).join(
			""
		)
	}`
		.toUpperCase();

export const hasInk = ( image: ImageData ) =>
	image.data.some( ( value, index ) => index % 4 === 3 && value > 0 );

export type PatchRequest = { source: PatchSource; point: Point; radius: number };

type Placement = {
	source: PatchSource;
	size: number;
	originX: number;
	originY: number;
	crop: Rect;
};

const placementOf = ( { source, point, radius }: PatchRequest, scale: number ): Placement => {
	const intrinsic = intrinsicSizeOf( source );
	const drawn = drawnBoxOf( source, intrinsic );
	const size = radius * 2 + 1;
	const originX = Math.floor( point.x * scale ) - radius;
	const originY = Math.floor( point.y * scale ) - radius;
	return {
		source,
		size,
		originX,
		originY,
		crop: {
			left: ( originX / scale - drawn.left ) / drawn.width * intrinsic.width,
			top: ( originY / scale - drawn.top ) / drawn.height * intrinsic.height,
			width: size / scale / drawn.width * intrinsic.width,
			height: size / scale / drawn.height * intrinsic.height
		}
	};
};

const cutOut = ( atlas: ImageData, left: number, size: number ) => {
	const image = new ImageData( size, size );
	for ( let row = 0; row < size; row++ ) {
		const from = ( row * atlas.width + left ) * 4;
		image.data.set( atlas.data.subarray( from, from + size * 4 ), row * size * 4 );
	}
	return image;
};

export const createPatchReader = () => {
	const unreadable = new WeakSet<Element>();
	const contexts = new Map<string, OffscreenCanvasRenderingContext2D | null>();

	const isReadable = ( source: PatchSource ) => {
		if ( unreadable.has( source ) || !isReady( source ) ) return false;
		const intrinsic = intrinsicSizeOf( source );
		return intrinsic.width > 0 && intrinsic.height > 0;
	};

	const contextOfSize = ( width: number, height: number ) => {
		const key = `${width}x${height}`;
		if ( !contexts.has( key ) ) {
			contexts.set( key, new OffscreenCanvas( width, height ).getContext( "2d" ) );
		}
		return { key, context: contexts.get( key ) ?? null };
	};

	const readTogether = ( placements: Placement[] ): ImageData[] | null => {
		const width = placements.reduce( ( total, { size } ) => total + size, 0 );
		const height = Math.max( ...placements.map( ( { size } ) => size ) );
		const { key, context } = contextOfSize( width, height );
		if ( !context ) return null;
		context.clearRect( 0, 0, width, height );
		context.imageSmoothingEnabled = false;
		let left = 0;
		const lefts = placements.map( ( { source, size, crop } ) => {
			context.drawImage(
				source,
				crop.left,
				crop.top,
				crop.width,
				crop.height,
				left,
				0,
				size,
				size
			);
			left += size;
			return left - size;
		} );
		try {
			const atlas = context.getImageData( 0, 0, width, height );
			return placements.map( ( { size }, index ) =>
				cutOut( atlas, lefts[index] ?? 0, size )
			);
		} catch {
			contexts.delete( key );
			return null;
		}
	};

	const readEach = ( placements: Placement[] ) =>
		placements.map( ( placement ) => {
			const [ image ] = readTogether( [ placement ] ) ?? [];
			if ( !image ) unreadable.add( placement.source );
			return image ?? null;
		} );

	const patches = ( requests: PatchRequest[] ): (Patch | null)[] => {
		const scale = window.devicePixelRatio || 1;
		const placements = requests.map( ( request ) =>
			isReadable( request.source ) ? placementOf( request, scale ) : null
		);
		const readable = placements.filter( ( placement ) => placement !== null );
		if ( readable.length === 0 ) return placements.map( () => null );
		const images = readTogether( readable ) ?? readEach( readable );
		let next = 0;
		return placements.map( ( placement ) => {
			if ( !placement ) return null;
			const image = images[next++];
			return image
				? { image, originX: placement.originX, originY: placement.originY, scale }
				: null;
		} );
	};

	const patch = ( source: PatchSource, point: Point, radius: number ) =>
		patches( [ { source, point, radius } ] )[0] ?? null;

	return { patch, patches, isUnreadable: ( source: Element ) => unreadable.has( source ) };
};

export const createLiveSampler = () => {
	const reader = createPatchReader();

	const sample = ( source: LiveSource, point: Point, radius: number ) => {
		const read = reader.patch( source, point, radius );
		if ( !read || !hasInk( read.image ) ) return null;
		const { data, width } = read.image;
		return Array.from(
			{ length: width },
			( _row, row ) =>
				Array.from( { length: width }, ( _column, column ) => {
					const index = ( row * width + column ) * 4;
					return ( data[index + 3] ?? 0 ) === 0
						? null
						: hexOf( data[index] ?? 0, data[index + 1] ?? 0, data[index + 2] ?? 0 );
				} )
		);
	};

	return { sample, isUnreadable: reader.isUnreadable };
};
