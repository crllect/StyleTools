import type { Page } from "playwright";

export type WeightedPixels = { total: number; differing: number };

export type ImageDifference = {
	sizes: string;
	sameSize: boolean;
	pixels: number;
	differing: number;
	largest: number;
	weighted: WeightedPixels;
};

export type Pixels = { width: number; height: number; data: ArrayLike<number> };

export type CompareOptions = { tolerance: number; maxShift: number; edgeWeight: number };

export const compareImages = (
	a: Pixels,
	b: Pixels,
	{ tolerance, maxShift, edgeWeight }: CompareOptions
): ImageDifference => {
	const edgeGradient = 32;
	const weightsOf = ( { width, height, data }: Pixels ) => {
		const weights = new Uint8Array( width * height ).fill( 1 );
		if ( edgeWeight === 1 ) return weights;
		const luminance = new Float32Array( width * height );
		for ( let index = 0; index < luminance.length; index++ ) {
			const at = index * 4;
			luminance[index] = ( 0.299 * ( data[at] ?? 0 )
				+ 0.587 * ( data[at + 1] ?? 0 )
				+ 0.114 * ( data[at + 2] ?? 0 ) )
				* ( data[at + 3] ?? 0 )
				/ 255;
		}
		const markAround = ( x: number, y: number ) => {
			for ( let dy = -1; dy <= 1; dy++ ) {
				for ( let dx = -1; dx <= 1; dx++ ) {
					const nx = x + dx;
					const ny = y + dy;
					if ( nx >= 0 && ny >= 0 && nx < width && ny < height ) {
						weights[ny * width + nx] = edgeWeight;
					}
				}
			}
		};
		const at = ( x: number, y: number ) => luminance[y * width + x] ?? 0;
		for ( let y = 0; y < height; y++ ) {
			for ( let x = 0; x < width; x++ ) {
				const here = at( x, y );
				const right = x + 1 < width ? Math.abs( here - at( x + 1, y ) ) : 0;
				const below = y + 1 < height ? Math.abs( here - at( x, y + 1 ) ) : 0;
				if ( Math.max( right, below ) > edgeGradient ) markAround( x, y );
			}
		}
		return weights;
	};
	const sumOf = ( weights: Uint8Array ) => weights.reduce( ( sum, weight ) => sum + weight, 0 );
	const aWeights = weightsOf( a );
	const bWeights = weightsOf( b );
	const aTotal = sumOf( aWeights );
	const bTotal = sumOf( bWeights );
	const pixels = Math.max( a.width * a.height, b.width * b.height );
	const offsetsAround = ( center: number ) =>
		Array.from( { length: maxShift * 2 + 1 }, ( _, index ) => center + index - maxShift );
	const centered = ( first: number, second: number ) => Math.round( ( second - first ) / 2 );
	const unique = ( values: number[] ) => [ ...new Set( values ) ];
	const xOffsets = unique( [
		...offsetsAround( 0 ),
		...offsetsAround( centered( a.width, b.width ) )
	] );
	const yOffsets = unique( [
		...offsetsAround( 0 ),
		...offsetsAround( centered( a.height, b.height ) )
	] );
	const compareAt = ( dx: number, dy: number ) => {
		let overlap = 0;
		let differing = 0;
		let largest = 0;
		let aCovered = 0;
		let bCovered = 0;
		let pairedWeight = 0;
		let differingWeight = 0;
		for ( let y = Math.max( 0, -dy ); y < a.height && y + dy < b.height; y++ ) {
			for ( let x = Math.max( 0, -dx ); x < a.width && x + dx < b.width; x++ ) {
				const firstPixel = y * a.width + x;
				const secondPixel = ( y + dy ) * b.width + x + dx;
				let delta = 0;
				for ( let channel = 0; channel < 4; channel++ ) {
					delta = Math.max(
						delta,
						Math.abs(
							( a.data[firstPixel * 4 + channel] ?? 0 )
								- ( b.data[secondPixel * 4 + channel] ?? 0 )
						)
					);
				}
				const firstWeight = aWeights[firstPixel] ?? 1;
				const secondWeight = bWeights[secondPixel] ?? 1;
				const weight = Math.max( firstWeight, secondWeight );
				overlap++;
				aCovered += firstWeight;
				bCovered += secondWeight;
				pairedWeight += weight;
				if ( delta > tolerance ) {
					differing++;
					differingWeight += weight;
				}
				largest = Math.max( largest, delta );
			}
		}
		const unpaired = aTotal - aCovered + bTotal - bCovered;
		return {
			differing: differing + pixels - overlap,
			largest,
			weighted: { total: pairedWeight + unpaired, differing: differingWeight + unpaired }
		};
	};
	type Found = ReturnType<typeof compareAt>;
	const rankOf = ( found: Found ) =>
		edgeWeight === 1 ? found.differing : found.weighted.differing;
	let best: Found | null = null;
	for ( const dy of yOffsets ) {
		for ( const dx of xOffsets ) {
			const found = compareAt( dx, dy );
			if ( !best || rankOf( found ) < rankOf( best ) ) best = found;
		}
	}
	const found = best ?? compareAt( 0, 0 );
	const sameSize = a.width === b.width && a.height === b.height;
	const sizeOf = ( image: Pixels ) => `${image.width}×${image.height}`;
	return {
		sizes: sameSize ? sizeOf( a ) : `${sizeOf( a )} vs ${sizeOf( b )}`,
		sameSize,
		pixels,
		differing: found.differing,
		largest: found.largest,
		weighted: found.weighted
	};
};

export const weightedMatchOf = ( { weighted }: ImageDifference ) =>
	weighted.total === 0 ? 1 : 1 - weighted.differing / weighted.total;

export const flatMatchOf = ( { differing, pixels }: ImageDifference ) =>
	pixels === 0 ? 1 : 1 - differing / pixels;

const compareInPage = `async ( [ firstPng, secondPng, options ] ) => {
	const load = async ( base64 ) => {
		const image = new Image();
		image.src = "data:image/png;base64," + base64;
		await image.decode();
		const canvas = new OffscreenCanvas( image.width, image.height );
		const context = canvas.getContext( "2d" );
		context.drawImage( image, 0, 0 );
		return context.getImageData( 0, 0, image.width, image.height );
	};
	const [ a, b ] = await Promise.all( [ load( firstPng ), load( secondPng ) ] );
	return ( ${compareImages.toString()} )( a, b, options );
}`;

export const imageDifference = (
	page: Page,
	first: Buffer,
	second: Buffer,
	{ tolerance = 0, maxShift = 0, edgeWeight = 1 }: Partial<CompareOptions> = {}
) => page.evaluate<ImageDifference>(
	`( ${compareInPage} )( ${
		JSON.stringify( [
			first.toString( "base64" ),
			second.toString( "base64" ),
			{ tolerance, maxShift, edgeWeight }
		] )
	} )`
);
