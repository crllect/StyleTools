export type ProgressPoint = { at: number; progress: number };

type Curve = [ number, number, number, number ];

const presets: [ string, Curve ][] = [
	[ "linear", [ 0, 0, 1, 1 ] ],
	[ "ease", [ 0.25, 0.1, 0.25, 1 ] ],
	[ "ease-in", [ 0.42, 0, 1, 1 ] ],
	[ "ease-out", [ 0, 0, 0.58, 1 ] ],
	[ "ease-in-out", [ 0.42, 0, 0.58, 1 ] ]
];
const steps = [ 0.2, 0.1, 0.05, 0.02, 0.01 ];
const maxFitPoints = 24;
const newtonPasses = 8;
const minY = -1;
const maxY = 2;

const bezierAt = ( a: number, b: number, s: number ) => {
	const inverse = 1 - s;
	return 3 * inverse * inverse * s * a + 3 * inverse * s * s * b + s * s * s;
};

const slopeAt = ( a: number, b: number, s: number ) => {
	const inverse = 1 - s;
	return 3 * inverse * inverse * a + 6 * inverse * s * ( b - a ) + 3 * s * s * ( 1 - b );
};

const progressAt = ( [ x1, y1, x2, y2 ]: Curve, at: number ) => {
	let s = at;
	for ( let pass = 0; pass < newtonPasses; pass++ ) {
		const slope = slopeAt( x1, x2, s );
		if ( Math.abs( slope ) < 1e-6 ) break;
		s = Math.min( 1, Math.max( 0, s - ( bezierAt( x1, x2, s ) - at ) / slope ) );
	}
	return bezierAt( y1, y2, s );
};

const errorsOf = ( curve: Curve, points: ProgressPoint[] ) =>
	points.map( ( { at, progress } ) => Math.abs( progressAt( curve, at ) - progress ) );

const squaredError = ( curve: Curve, points: ProgressPoint[] ) =>
	errorsOf( curve, points ).reduce( ( sum, error ) => sum + error * error, 0 );

const fewer = ( points: ProgressPoint[] ) => {
	if ( points.length <= maxFitPoints ) return points;
	const stride = ( points.length - 1 ) / ( maxFitPoints - 1 );
	return Array.from(
		{ length: maxFitPoints },
		( _, index ) => points[Math.round( index * stride )] as ProgressPoint
	);
};

const clamped = ( curve: Curve ): Curve => [
	Math.min( 1, Math.max( 0, curve[0] ) ),
	Math.min( maxY, Math.max( minY, curve[1] ) ),
	Math.min( 1, Math.max( 0, curve[2] ) ),
	Math.min( maxY, Math.max( minY, curve[3] ) )
];

const rounded = ( curve: Curve ): Curve =>
	curve.map( ( value ) => Math.round( value * 100 ) / 100 ) as Curve;

const refined = ( start: Curve, points: ProgressPoint[] ) => {
	let best = start;
	let bestError = squaredError( best, points );
	for ( const step of steps ) {
		let improved = true;
		while ( improved ) {
			improved = false;
			for ( let place = 0; place < 4; place++ ) {
				for ( const direction of [ -1, 1 ] ) {
					const candidate = clamped(
						best.map( ( value, index ) =>
							index === place ? value + direction * step : value
						) as Curve
					);
					const error = squaredError( candidate, points );
					if ( error < bestError ) {
						best = candidate;
						bestError = error;
						improved = true;
					}
				}
			}
		}
	}
	return rounded( best );
};

const easingText = ( curve: Curve ) =>
	presets
		.find( ( [ , preset ] ) => preset.every( ( value, index ) => value === curve[index] ) )
		?.[0]
		?? `cubic-bezier(${curve.join( ", " )})`;

export const fitEasing = ( points: ProgressPoint[] ) => {
	const sample = fewer( points );
	const [ , start ] = presets
		.map( ( [ , curve ] ) => [ squaredError( curve, sample ), curve ] as const )
		.sort( ( [ a ], [ b ] ) => a - b )[0] ?? [ 0, presets[0]?.[1] ?? [ 0, 0, 1, 1 ] ];
	const curve = refined( start, sample );
	const errors = errorsOf( curve, points );
	const worst = errors.indexOf( Math.max( ...errors ) );
	return { easing: easingText( curve ), error: errors[worst] ?? 0, worst };
};
