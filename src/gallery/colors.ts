import type { ComponentCapture } from "../shared/capture/components";
import { variantDeclarationsOf } from "../shared/capture/components";

export type Rgba = { red: number; green: number; blue: number; alpha: number };

export type UsedColor = { name: string; value: string; rgba: Rgba };

const literalColor =
	/#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|oklab|oklch|lab|lch|color|color-mix)\((?:[^()]|\([^()]*\))*\)/gi;
const variableDeclaration = /(--[\w-]+)\s*:\s*([^;{}]+);/g;
const sampleSide = 24;

let probe: CanvasRenderingContext2D | null = null;

const probeContext = () => {
	if ( probe ) return probe;
	const canvas = document.createElement( "canvas" );
	canvas.width = 1;
	canvas.height = 1;
	probe = canvas.getContext( "2d", { willReadFrequently: true } );
	return probe;
};

const isColor = ( value: string ) => CSS.supports( "color", value ) && !/var\(/.test( value );

export const rgbaOf = ( value: string ): Rgba | null => {
	const context = probeContext();
	if ( !context || !isColor( value ) ) return null;
	context.clearRect( 0, 0, 1, 1 );
	context.fillStyle = value;
	context.fillRect( 0, 0, 1, 1 );
	const [ red = 0, green = 0, blue = 0, alpha = 0 ] = context.getImageData( 0, 0, 1, 1 ).data;
	return { red, green, blue, alpha: alpha / 255 };
};

const channelHex = ( channel: number ) => Math.round( channel ).toString( 16 ).padStart( 2, "0" );

export const hexOf = ( { red, green, blue }: Rgba ) =>
	`#${channelHex( red )}${channelHex( green )}${channelHex( blue )}`;

export const withAlpha = ( hex: string, alpha: number ) => {
	if ( alpha >= 0.995 ) return hex;
	const value = Number.parseInt( hex.slice( 1 ), 16 );
	return `rgb(${value >> 16 & 255} ${value >> 8 & 255} ${value & 255} / ${
		Math.round( alpha * 1000 ) / 1000
	})`;
};

export const colorsUsedBy = ( capture: ComponentCapture ): UsedColor[] => {
	const found = new Map<string, UsedColor>();
	const note = ( name: string, value: string ) => {
		if ( found.has( name ) ) return;
		const rgba = rgbaOf( value );
		if ( rgba ) found.set( name, { name, value, rgba } );
	};
	for (
		const [ , name = "", value = "" ] of [ capture.rootCss, ...capture.rootVariables ]
			.join( "\n" )
			.matchAll( variableDeclaration )
	) {
		note( name, value.trim() );
	}
	const declarations = [
		...capture.rules.flatMap( ( rule ) => rule.declarations ),
		...capture.variants.flatMap( variantDeclarationsOf )
	];
	for ( const declaration of declarations ) {
		if ( declaration.trimStart().startsWith( "--" ) ) continue;
		for ( const [ value ] of declaration.matchAll( literalColor ) ) note( value, value );
	}
	return [ ...found.values() ];
};

export const averageColorOf = ( src: string ) =>
	new Promise<string | null>( ( resolve ) => {
		const image = new Image();
		image.onload = () => {
			const canvas = document.createElement( "canvas" );
			canvas.width = sampleSide;
			canvas.height = sampleSide;
			const context = canvas.getContext( "2d", { willReadFrequently: true } );
			if ( !context ) {
				resolve( null );
				return;
			}
			context.drawImage( image, 0, 0, sampleSide, sampleSide );
			const data = context.getImageData( 0, 0, sampleSide, sampleSide ).data;
			const totals = [ 0, 0, 0 ];
			const pixels = data.length / 4;
			for ( let index = 0; index < data.length; index += 4 ) {
				totals[0] = ( totals[0] ?? 0 ) + ( data[index] ?? 0 );
				totals[1] = ( totals[1] ?? 0 ) + ( data[index + 1] ?? 0 );
				totals[2] = ( totals[2] ?? 0 ) + ( data[index + 2] ?? 0 );
			}
			const [ red = 0, green = 0, blue = 0 ] = totals.map( ( total ) => total / pixels );
			resolve( hexOf( { red, green, blue, alpha: 1 } ) );
		};
		image.onerror = () => resolve( null );
		image.src = src;
	} );

export const solidBackdropOf = async ( capture: ComponentCapture ) => {
	const fromImage = capture.backdropImage
		? await averageColorOf( capture.backdropImage.src )
		: null;
	if ( fromImage ) return fromImage;
	const rgba = rgbaOf( capture.backdrop );
	return rgba ? hexOf( rgba ) : "#ffffff";
};
