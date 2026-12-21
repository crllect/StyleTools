const maxColors: i32 = 8192;
const channelsPerColor: usize = 3;
const valuesPerResult: usize = 6;
const bytesPerValue: usize = 8;
const rgbBuffer: usize = memory.data( 196608 );
const resultBuffer: usize = memory.data( 393216 );
const representativeBuffer: usize = memory.data( 32768 );

export function rgbPointer (): usize {
	return rgbBuffer;
}

export function resultPointer (): usize {
	return resultBuffer;
}

export function capacity (): i32 {
	return maxColors;
}

function channelAt ( color: i32, channel: usize ): f64 {
	return load<f64>( rgbBuffer + ( <usize> color * channelsPerColor + channel ) * bytesPerValue );
}

function resultAt ( color: i32, slot: usize ): f64 {
	return load<f64>( resultBuffer + ( <usize> color * valuesPerResult + slot ) * bytesPerValue );
}

function setResult ( color: i32, slot: usize, value: f64 ): void {
	store<f64>( resultBuffer + ( <usize> color * valuesPerResult + slot ) * bytesPerValue, value );
}

function toLinear ( channel: f64 ): f64 {
	const normalized = channel / 255.0;
	return normalized <= 0.04045
		? normalized / 12.92
		: Math.pow( ( normalized + 0.055 ) / 1.055, 2.4 );
}

function writeOklab ( color: i32 ): void {
	const red = toLinear( channelAt( color, 0 ) );
	const green = toLinear( channelAt( color, 1 ) );
	const blue = toLinear( channelAt( color, 2 ) );
	const long = Math.cbrt( 0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue );
	const medium = Math.cbrt( 0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue );
	const short = Math.cbrt( 0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue );
	setResult( color, 0, 0.2104542553 * long + 0.793617785 * medium - 0.0040720468 * short );
	setResult( color, 1, 1.9779984951 * long - 2.428592205 * medium + 0.4505937099 * short );
	setResult( color, 2, 0.0259040371 * long + 0.7827717662 * medium - 0.808675766 * short );
}

function hueInDegrees ( y: f64, x: f64 ): f64 {
	const degrees = Math.atan2( y, x ) * 180.0 / Math.PI;
	return degrees < 0.0 ? degrees + 360.0 : degrees;
}

function writeOklch ( color: i32 ): void {
	writeOklab( color );
	const greenRed = resultAt( color, 1 );
	const blueYellow = resultAt( color, 2 );
	const chroma = Math.hypot( greenRed, blueYellow );
	setResult( color, 1, chroma );
	setResult( color, 2, chroma < 0.0001 ? 0.0 : hueInDegrees( blueYellow, greenRed ) );
}

function writeHsl ( color: i32 ): void {
	const red = channelAt( color, 0 ) / 255.0;
	const green = channelAt( color, 1 ) / 255.0;
	const blue = channelAt( color, 2 ) / 255.0;
	const brightest = Math.max( red, Math.max( green, blue ) );
	const darkest = Math.min( red, Math.min( green, blue ) );
	const range = brightest - darkest;
	const lightness = ( brightest + darkest ) / 2.0;
	let hue = 0.0;
	let saturation = 0.0;
	if ( range > 0.0 ) {
		saturation = range / ( 1.0 - Math.abs( 2.0 * lightness - 1.0 ) );
		if ( brightest == red ) hue = ( green - blue ) / range + ( green < blue ? 6.0 : 0.0 );
		else if ( brightest == green ) hue = ( blue - red ) / range + 2.0;
		else hue = ( red - green ) / range + 4.0;
	}
	setResult( color, 3, hue * 60.0 );
	setResult( color, 4, saturation * 100.0 );
	setResult( color, 5, lightness * 100.0 );
}

export function describeColors ( count: i32 ): void {
	for ( let color = 0; color < count; color++ ) {
		writeOklch( color );
		writeHsl( color );
	}
}

function oklabDistance ( first: i32, second: i32 ): f64 {
	const lightness = resultAt( first, 0 ) - resultAt( second, 0 );
	const greenRed = resultAt( first, 1 ) - resultAt( second, 1 );
	const blueYellow = resultAt( first, 2 ) - resultAt( second, 2 );
	return Math.sqrt( lightness * lightness + greenRed * greenRed + blueYellow * blueYellow );
}

function representativeAt ( cluster: i32 ): i32 {
	return load<i32>( representativeBuffer + <usize> cluster * 4 );
}

function nearestRepresentative ( color: i32, clusterCount: i32, threshold: f64 ): i32 {
	for ( let cluster = 0; cluster < clusterCount; cluster++ ) {
		const representative = representativeAt( cluster );
		if ( oklabDistance( color, representative ) < threshold ) return representative;
	}
	return -1;
}

export function clusterColors ( count: i32, threshold: f64 ): i32 {
	let clusterCount = 0;
	for ( let color = 0; color < count; color++ ) {
		writeOklab( color );
		const representative = nearestRepresentative( color, clusterCount, threshold );
		if ( representative >= 0 ) {
			setResult( color, 3, <f64> representative );
			continue;
		}
		store<i32>( representativeBuffer + <usize> clusterCount * 4, color );
		setResult( color, 3, <f64> color );
		clusterCount++;
	}
	return clusterCount;
}

function relativeLuminance ( red: f64, green: f64, blue: f64 ): f64 {
	return 0.2126 * toLinear( red ) + 0.7152 * toLinear( green ) + 0.0722 * toLinear( blue );
}

export function wcagContrast (
	textRed: f64,
	textGreen: f64,
	textBlue: f64,
	backgroundRed: f64,
	backgroundGreen: f64,
	backgroundBlue: f64
): f64 {
	const text = relativeLuminance( textRed, textGreen, textBlue );
	const background = relativeLuminance( backgroundRed, backgroundGreen, backgroundBlue );
	return ( Math.max( text, background ) + 0.05 ) / ( Math.min( text, background ) + 0.05 );
}

function apcaLuminance ( red: f64, green: f64, blue: f64 ): f64 {
	const luminance = 0.2126729 * Math.pow( red / 255.0, 2.4 )
		+ 0.7151522 * Math.pow( green / 255.0, 2.4 )
		+ 0.072175 * Math.pow( blue / 255.0, 2.4 );
	return luminance > 0.022 ? luminance : luminance + Math.pow( 0.022 - luminance, 1.414 );
}

export function apcaContrast (
	textRed: f64,
	textGreen: f64,
	textBlue: f64,
	backgroundRed: f64,
	backgroundGreen: f64,
	backgroundBlue: f64
): f64 {
	const text = apcaLuminance( textRed, textGreen, textBlue );
	const background = apcaLuminance( backgroundRed, backgroundGreen, backgroundBlue );
	if ( Math.abs( background - text ) < 0.0005 ) return 0.0;
	if ( background > text ) {
		const darkOnLight = ( Math.pow( background, 0.56 ) - Math.pow( text, 0.57 ) ) * 1.14;
		return darkOnLight < 0.1 ? 0.0 : ( darkOnLight - 0.027 ) * 100.0;
	}
	const lightOnDark = ( Math.pow( background, 0.65 ) - Math.pow( text, 0.62 ) ) * 1.14;
	return lightOnDark > -0.1 ? 0.0 : ( lightOnDark + 0.027 ) * 100.0;
}
