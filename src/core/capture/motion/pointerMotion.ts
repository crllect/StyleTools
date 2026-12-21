import type { Point } from "../../overlay/geometry";

export type FollowerOutput =
	| { kind: "translate" }
	| { kind: "rotate" }
	| { kind: "transformTranslate" }
	| { kind: "transformRotate" }
	| { kind: "position"; properties: [ string | null, string | null ] };

export type AngleMapping = { kind: "angle"; gain: 1 | -1; offset: number };

export type DirectionMapping = {
	kind: "direction";
	radius: number;
	gain: number | null;
	rest: Point;
};

export type LinearMapping = {
	kind: "linear";
	gain: Point;
	rest: Point;
	low: Point;
	high: Point;
	axes: [ boolean, boolean ];
};

export type PointerMapping = AngleMapping | DirectionMapping | LinearMapping;

export type FollowerAnchor = { from: "parent" | "self" | "viewport"; offset: Point };

export type Follower<Target> = {
	target: Target;
	properties: string[];
	output: FollowerOutput;
	anchor: FollowerAnchor;
	mapping: PointerMapping;
	error: number;
};

export type FitFrame = { pointer: Point; own: Point; parent: Point; values: number[] };

export type Fit = { anchor: FollowerAnchor; mapping: PointerMapping; error: number };

type Sample = { time: number; value: string };

type FrameOf = {
	time: number;
	pointer: Point;
	own: Point;
	parent: Point;
	inline: Readonly<Record<string, string>>;
};

type ValueReader = ( property: string ) => string | undefined;

const minFrames = 10;
const minPointerSpread = 40;
const minPlanarRange = 2;
const minAngleRange = 10;
const maxPlanarError = 1.5;
const maxAngleError = 3;
const minAngleDistance = 8;
const minAngleBins = 3;
const angleBinDegrees = 30;
const saturation = 0.9;
const degrees = 180 / Math.PI;

const median = ( values: number[] ) => {
	const sorted = [ ...values ].sort( ( a, b ) => a - b );
	const middle = Math.floor( sorted.length / 2 );
	return sorted.length % 2 === 0
		? ( ( sorted[middle - 1] ?? 0 ) + ( sorted[middle] ?? 0 ) ) / 2
		: sorted[middle] ?? 0;
};

const rootMeanSquare = ( values: number[] ) =>
	values.length === 0
		? Infinity
		: Math.sqrt( values.reduce( ( sum, value ) => sum + value * value, 0 ) / values.length );

const rangeOf = ( values: number[] ) => Math.max( ...values ) - Math.min( ...values );

const clamp = ( value: number, low: number, high: number ) =>
	Math.min( Math.max( value, low ), high );

export const wrapDegrees = ( angle: number ) => ( ( ( angle + 180 ) % 360 ) + 360 ) % 360 - 180;

const circularMean = ( angles: number[] ) =>
	Math.atan2(
		angles.reduce( ( sum, angle ) => sum + Math.sin( angle / degrees ), 0 ),
		angles.reduce( ( sum, angle ) => sum + Math.cos( angle / degrees ), 0 )
	) * degrees;

const pointerSpreadOf = ( frames: FitFrame[] ) =>
	Math.hypot(
		rangeOf( frames.map( ( { pointer } ) => pointer.x ) ),
		rangeOf( frames.map( ( { pointer } ) => pointer.y ) )
	);

const medianOffset = ( frames: FitFrame[], pointOf: ( frame: FitFrame ) => Point ) => ( {
	x: median( frames.map( ( frame ) => pointOf( frame ).x - frame.parent.x ) ),
	y: median( frames.map( ( frame ) => pointOf( frame ).y - frame.parent.y ) )
} );

const anchorPointOf = ( { from, offset }: FollowerAnchor, frame: FitFrame ): Point => {
	if ( from === "viewport" ) return { x: 0, y: 0 };
	const base = from === "parent" ? frame.parent : frame.own;
	return { x: base.x + offset.x, y: base.y + offset.y };
};

const towardsPointer = ( anchor: FollowerAnchor, frame: FitFrame ): Point => {
	const at = anchorPointOf( anchor, frame );
	return { x: frame.pointer.x - at.x, y: frame.pointer.y - at.y };
};

const fitAngle = ( frames: FitFrame[], anchor: FollowerAnchor ): Fit | null => {
	const usable = frames.filter( ( frame ) => {
		const { x, y } = towardsPointer( anchor, frame );
		return Math.hypot( x, y ) >= minAngleDistance;
	} );
	if ( usable.length < minFrames ) return null;
	const pointerAngles = usable.map( ( frame ) => {
		const { x, y } = towardsPointer( anchor, frame );
		return Math.atan2( y, x ) * degrees;
	} );
	const bins = new Set(
		pointerAngles.map( ( angle ) => Math.floor( ( angle + 180 ) / angleBinDegrees ) )
	);
	if ( bins.size < minAngleBins ) return null;
	const values = usable.map( ( { values: [ value = 0 ] } ) => value );
	const fits = ( [ 1, -1 ] as const ).map( ( gain ) => {
		const residuals = values.map( ( value, index ) =>
			wrapDegrees( value - gain * ( pointerAngles[index] ?? 0 ) )
		);
		const offset = circularMean( residuals );
		const error = rootMeanSquare(
			residuals.map( ( residual ) => wrapDegrees( residual - offset ) )
		);
		return { anchor, mapping: { kind: "angle", gain, offset } as const, error };
	} );
	const best = fits.reduce( ( a, b ) => ( b.error < a.error ? b : a ) );
	return best.error <= maxAngleError ? best : null;
};

const restOf = ( frames: FitFrame[], isOffset: boolean ): Point => {
	if ( isOffset ) return { x: 0, y: 0 };
	const xs = frames.map( ( { values: [ x = 0 ] } ) => x );
	const ys = frames.map( ( { values: [ , y = 0 ] } ) => y );
	return {
		x: ( Math.min( ...xs ) + Math.max( ...xs ) ) / 2,
		y: ( Math.min( ...ys ) + Math.max( ...ys ) ) / 2
	};
};

const restAnchorOf = ( frames: FitFrame[], rest: Point ): FollowerAnchor => ( {
	from: "parent",
	offset: medianOffset( frames, ( { own, values: [ x = 0, y = 0 ] } ) => ( {
		x: own.x - ( x - rest.x ),
		y: own.y - ( y - rest.y )
	} ) )
} );

const fitDirection = ( frames: FitFrame[], anchor: FollowerAnchor, rest: Point ): Fit | null => {
	const offsets = frames.map( ( { values: [ x = 0, y = 0 ] } ) => ( {
		x: x - rest.x,
		y: y - rest.y
	} ) );
	const lengths = offsets.map( ( { x, y } ) => Math.hypot( x, y ) );
	const radius = Math.max( ...lengths );
	if ( radius < minPlanarRange ) return null;
	const directions = frames.map( ( frame ) => towardsPointer( anchor, frame ) );
	const reaches = directions.map( ( { x, y } ) => Math.hypot( x, y ) );
	const ratios = lengths.flatMap( ( length, index ) => {
		const reach = reaches[index] ?? 0;
		return length < radius * saturation && reach > 1 ? [ length / reach ] : [];
	} );
	const gain = ratios.length >= 3 ? median( ratios ) : null;
	const error = rootMeanSquare(
		directions.map( ( { x, y }, index ) => {
			const reach = reaches[index] ?? 0;
			const length = gain === null ? radius : Math.min( radius, reach * gain );
			const scale = reach > 0 ? length / reach : 0;
			const offset = offsets[index] ?? { x: 0, y: 0 };
			return Math.hypot( x * scale - offset.x, y * scale - offset.y );
		} )
	);
	return error <= maxPlanarError
		? { anchor, mapping: { kind: "direction", radius, gain, rest }, error }
		: null;
};

type AxisFit = { gain: number; rest: number; low: number; high: number; residuals: number[] };

const fitAxis = ( inputs: number[], outputs: number[] ): AxisFit => {
	const low = Math.min( ...outputs );
	const high = Math.max( ...outputs );
	const margin = ( high - low ) * ( 1 - saturation ) / 2;
	const inside = outputs.flatMap( ( output, index ) =>
		output > low + margin && output < high - margin ? [ index ] : []
	);
	const used = inside.length >= 3 ? inside : outputs.map( ( _, index ) => index );
	const xs = used.map( ( index ) => inputs[index] ?? 0 );
	const ys = used.map( ( index ) => outputs[index] ?? 0 );
	const meanX = xs.reduce( ( sum, x ) => sum + x, 0 ) / xs.length;
	const meanY = ys.reduce( ( sum, y ) => sum + y, 0 ) / ys.length;
	const spread = xs.reduce( ( sum, x ) => sum + ( x - meanX ) ** 2, 0 );
	const gain = spread > 0
		? xs.reduce( ( sum, x, index ) => sum + ( x - meanX ) * ( ( ys[index] ?? 0 ) - meanY ), 0 )
			/ spread
		: 0;
	const rest = meanY - gain * meanX;
	return {
		gain,
		rest,
		low,
		high,
		residuals: outputs.map( ( output, index ) =>
			clamp( rest + gain * ( inputs[index] ?? 0 ), low, high ) - output
		)
	};
};

const fitLinear = (
	frames: FitFrame[],
	anchor: FollowerAnchor,
	axes: [ boolean, boolean ]
): Fit | null => {
	const directions = frames.map( ( frame ) => towardsPointer( anchor, frame ) );
	const [ hasX, hasY ] = axes;
	const xFit = fitAxis(
		directions.map( ( { x } ) => x ),
		frames.map( ( { values: [ x = 0 ] } ) => x )
	);
	const yFit = fitAxis(
		directions.map( ( { y } ) => y ),
		frames.map( ( { values: [ , y = 0 ] } ) => y )
	);
	const ranges = [ hasX ? xFit.high - xFit.low : 0, hasY ? yFit.high - yFit.low : 0 ];
	if ( Math.max( ...ranges ) < minPlanarRange ) return null;
	const error = rootMeanSquare(
		frames.map( ( _, index ) =>
			Math.hypot(
				hasX ? xFit.residuals[index] ?? 0 : 0,
				hasY ? yFit.residuals[index] ?? 0 : 0
			)
		)
	);
	if ( error > maxPlanarError ) return null;
	return {
		anchor,
		mapping: {
			kind: "linear",
			gain: { x: xFit.gain, y: yFit.gain },
			rest: { x: xFit.rest, y: yFit.rest },
			low: { x: xFit.low, y: yFit.low },
			high: { x: xFit.high, y: yFit.high },
			axes
		},
		error
	};
};

const bestOf = ( fits: (Fit | null)[] ) =>
	fits.reduce<Fit | null>(
		( best, fit ) => ( fit && ( !best || fit.error < best.error ) ? fit : best ),
		null
	);

export const fitAngleFollower = ( frames: FitFrame[], isRoot: boolean ): Fit | null => {
	if ( frames.length < minFrames || pointerSpreadOf( frames ) < minPointerSpread ) return null;
	if ( rangeOf( frames.map( ( { values: [ value = 0 ] } ) => value ) ) < minAngleRange ) {
		return null;
	}
	const own: FollowerAnchor = isRoot
		? { from: "self", offset: { x: 0, y: 0 } }
		: { from: "parent", offset: medianOffset( frames, ( { own } ) => own ) };
	return fitAngle( frames, own );
};

export const fitPlanarFollower = (
	frames: FitFrame[],
	{ axes, isOffset }: { axes: [ boolean, boolean ]; isOffset: boolean }
): Fit | null => {
	if ( frames.length < minFrames || pointerSpreadOf( frames ) < minPointerSpread ) return null;
	const rest = restOf( frames, isOffset );
	const restAnchor = restAnchorOf( frames, rest );
	const parentAnchor: FollowerAnchor = { from: "parent", offset: { x: 0, y: 0 } };
	const viewport: FollowerAnchor = { from: "viewport", offset: { x: 0, y: 0 } };
	const isPlanar = axes[0] && axes[1];
	return bestOf( [
		isPlanar ? fitDirection( frames, restAnchor, rest ) : null,
		isPlanar ? fitDirection( frames, parentAnchor, rest ) : null,
		fitLinear( frames, parentAnchor, axes ),
		fitLinear( frames, viewport, axes )
	] );
};

const pixelValue = /^(-?[\d.]+(?:e-?\d+)?)px$/;
const degreeValue = /^(-?[\d.]+(?:e-?\d+)?)deg$/;
const matrixValue = /^matrix\(([^)]*)\)$/;
const nearlyZero = 1e-3;

const pixelsOf = ( value: string ) => {
	const match = pixelValue.exec( value.trim() );
	return match ? Number( match[1] ) : null;
};

export const translateChannels = ( value: string ): number[] | null => {
	if ( value === "none" ) return [ 0, 0 ];
	const parts = value.trim().split( /\s+/ ).map( pixelsOf );
	if ( parts.length === 0 || parts.length > 3 || parts.some( ( part ) => part === null ) ) {
		return null;
	}
	return [ parts[0] ?? 0, parts[1] ?? 0 ];
};

export const rotateChannels = ( value: string ): number[] | null => {
	if ( value === "none" ) return [ 0 ];
	const match = degreeValue.exec( value.trim() );
	return match ? [ Number( match[1] ) ] : null;
};

const matrixOf = ( value: string ) => {
	if ( value === "none" ) return [ 1, 0, 0, 1, 0, 0 ];
	const numbers = matrixValue.exec( value.trim() )?.[1]?.split( "," ).map( Number );
	return numbers && numbers.length === 6 && !numbers.some( Number.isNaN ) ? numbers : null;
};

export const transformTranslateChannels = ( value: string ): number[] | null => {
	const matrix = matrixOf( value );
	if ( !matrix ) return null;
	const [ a = 1, b = 0, c = 0, d = 1, x = 0, y = 0 ] = matrix;
	const isTranslation = Math.abs( a - 1 ) < nearlyZero
		&& Math.abs( d - 1 ) < nearlyZero
		&& Math.abs( b ) < nearlyZero
		&& Math.abs( c ) < nearlyZero;
	return isTranslation ? [ x, y ] : null;
};

export const transformRotateChannels = ( value: string ): number[] | null => {
	const matrix = matrixOf( value );
	if ( !matrix ) return null;
	const [ a = 1, b = 0, c = 0, d = 1, x = 0, y = 0 ] = matrix;
	const isRotation = Math.abs( a - d ) < nearlyZero
		&& Math.abs( b + c ) < nearlyZero
		&& Math.abs( a * a + b * b - 1 ) < 0.02
		&& Math.abs( x ) < nearlyZero
		&& Math.abs( y ) < nearlyZero;
	return isRotation ? [ Math.atan2( b, a ) * degrees ] : null;
};

const positionPairs: [ string, string ][] = [ [ "left", "top" ], [ "cx", "cy" ], [ "x", "y" ] ];

export const valueAt = ( samples: Sample[], time: number ) => {
	let found = samples[0]?.value ?? "";
	for ( const sample of samples ) {
		if ( sample.time > time ) break;
		found = sample.value;
	}
	return found;
};

type Candidate = {
	properties: string[];
	output: FollowerOutput;
	isAngle: boolean;
	axes: [ boolean, boolean ];
	isOffset: boolean;
	channelsOf: ( read: ValueReader ) => number[] | null;
};

const candidatesOf = ( tracks: ReadonlyMap<string, Sample[]> ): Candidate[] => {
	const single = (
		property: string,
		output: FollowerOutput,
		parse: ( value: string ) => number[] | null,
		isAngle: boolean
	): Candidate[] =>
		tracks.has( property )
			? [ {
				properties: [ property ],
				output,
				isAngle,
				axes: [ true, true ],
				isOffset: true,
				channelsOf: ( read ) => {
					const value = read( property );
					return value === undefined ? null : parse( value );
				}
			} ]
			: [];
	const positions = positionPairs.flatMap( ( [ xProperty, yProperty ] ): Candidate[] => {
		const xSamples = tracks.get( xProperty );
		const ySamples = tracks.get( yProperty );
		if ( !xSamples && !ySamples ) return [];
		return [ {
			properties: [
				...( xSamples ? [ xProperty ] : [] ),
				...( ySamples ? [ yProperty ] : [] )
			],
			output: {
				kind: "position",
				properties: [ xSamples ? xProperty : null, ySamples ? yProperty : null ]
			},
			isAngle: false,
			axes: [ Boolean( xSamples ), Boolean( ySamples ) ],
			isOffset: false,
			channelsOf: ( read ) => {
				const x = xSamples ? pixelsOf( read( xProperty ) ?? "" ) : 0;
				const y = ySamples ? pixelsOf( read( yProperty ) ?? "" ) : 0;
				return x === null || y === null ? null : [ x, y ];
			}
		} ];
	} );
	return [
		...single( "translate", { kind: "translate" }, translateChannels, false ),
		...single( "rotate", { kind: "rotate" }, rotateChannels, true ),
		...single( "transform", { kind: "transformTranslate" }, transformTranslateChannels, false ),
		...single( "transform", { kind: "transformRotate" }, transformRotateChannels, true ),
		...positions
	];
};

const fitFramesOf = (
	candidate: Candidate,
	frames: FrameOf[],
	readerOf: ( frame: FrameOf ) => ValueReader
) => {
	const fitFrames: FitFrame[] = [];
	for ( const frame of frames ) {
		const values = candidate.channelsOf( readerOf( frame ) );
		if ( !values ) return null;
		fitFrames.push( { pointer: frame.pointer, own: frame.own, parent: frame.parent, values } );
	}
	return fitFrames;
};

export const pointerFollowersOf = <Target>(
	tracks: ReadonlyMap<Target, ReadonlyMap<string, Sample[]>>,
	pointerFrames: ReadonlyMap<Target, FrameOf[]>,
	isRoot: ( target: Target ) => boolean
): Follower<Target>[] =>
	[ ...pointerFrames ].flatMap( ( [ target, frames ] ) => {
		const byProperty = tracks.get( target );
		if ( !byProperty ) return [];
		const readers = [
			( frame: FrameOf ): ValueReader => ( property ) => frame.inline[property],
			( frame: FrameOf ): ValueReader => ( property ) => {
				const samples = byProperty.get( property );
				return samples ? valueAt( samples, frame.time ) : undefined;
			}
		];
		const taken = new Set<string>();
		return candidatesOf( byProperty ).flatMap( ( candidate ): Follower<Target>[] => {
			if ( candidate.properties.some( ( property ) => taken.has( property ) ) ) return [];
			if ( !candidate.isAngle && isRoot( target ) ) return [];
			const fitOf = ( readerOf: ( frame: FrameOf ) => ValueReader ) => {
				const fitFrames = fitFramesOf( candidate, frames, readerOf );
				if ( !fitFrames ) return null;
				return candidate.isAngle
					? fitAngleFollower( fitFrames, isRoot( target ) )
					: fitPlanarFollower( fitFrames, candidate );
			};
			const fit = readers.reduce<Fit | null>(
				( found, readerOf ) => found ?? fitOf( readerOf ),
				null
			);
			if ( !fit ) return [];
			candidate.properties.forEach( ( property ) => taken.add( property ) );
			return [ {
				target,
				properties: candidate.properties,
				output: candidate.output,
				anchor: fit.anchor,
				mapping: fit.mapping,
				error: fit.error
			} ];
		} );
	} );

export type ScriptFollower = Follower<string>;

const decimal = ( value: number ) => String( Number( value.toFixed( 3 ) ) );

const plus = ( value: number ) =>
	value === 0 ? "" : value > 0 ? ` + ${decimal( value )}` : ` - ${decimal( -value )}`;

const javascriptName = ( selector: string ) => {
	const base = selector.split( /__|\s|>/ ).at( -1 )?.replace(
		/[^a-zA-Z\d]+(.)?/g,
		( _match, next?: string ) => next ? next.toUpperCase() : ""
	) ?? "";
	const name = base.replace( /^\d+/, "" );
	return name ? name.charAt( 0 ).toLowerCase() + name.slice( 1 ) : "part";
};

export const variableNamesOf = ( selectors: string[], reserved: string[] = [] ) => {
	const used = new Set( reserved );
	return selectors.map( ( selector ) => {
		const base = selector === ":scope" ? "root" : javascriptName( selector );
		for ( let count = 1;; count++ ) {
			const name = count === 1 ? base : `${base}${count}`;
			if ( used.has( name ) ) continue;
			used.add( name );
			return name;
		}
	} );
};

const centerLine = ( name: string, { from, offset }: FollowerAnchor ) => {
	if ( from === "viewport" ) return [ "const centerX = 0;", "const centerY = 0;" ];
	const element = from === "parent" ? `${name}.parentElement` : name;
	return [
		`const [centerX, centerY] = centerOf(${element}, ${decimal( offset.x )}, ${
			decimal( offset.y )
		});`
	];
};

const valueLines = ( mapping: PointerMapping ) => {
	if ( mapping.kind === "angle" ) {
		return [
			"const angle = (Math.atan2(y - centerY, x - centerX) * 180) / Math.PI;",
			`const value = ${mapping.gain === 1 ? "angle" : "-angle"}${plus( mapping.offset )};`
		];
	}
	if ( mapping.kind === "direction" ) {
		const reach = mapping.gain === null
			? decimal( mapping.radius )
			: `Math.min(${decimal( mapping.radius )}, distance * ${decimal( mapping.gain )})`;
		return [
			"const dx = x - centerX;",
			"const dy = y - centerY;",
			"const distance = Math.hypot(dx, dy) || 1;",
			`const reach = ${reach};`,
			`const valueX = ${decimal( mapping.rest.x )} + (dx / distance) * reach;`,
			`const valueY = ${decimal( mapping.rest.y )} + (dy / distance) * reach;`
		];
	}
	const axis = ( letter: "x" | "y", center: string ) => {
		const upper = letter.toUpperCase();
		return `const value${upper} = clamp(${decimal( mapping.rest[letter] )} + ${
			decimal( mapping.gain[letter] )
		} * (${letter} - ${center}), ${decimal( mapping.low[letter] )}, ${
			decimal( mapping.high[letter] )
		});`;
	};
	return [
		...( mapping.axes[0] ? [ axis( "x", "centerX" ) ] : [] ),
		...( mapping.axes[1] ? [ axis( "y", "centerY" ) ] : [] )
	];
};

const writeLines = ( name: string, output: FollowerOutput ) => {
	if ( output.kind === "translate" ) {
		return [ `${name}.style.translate = \`\${valueX}px \${valueY}px\`;` ];
	}
	if ( output.kind === "rotate" ) return [ `${name}.style.rotate = \`\${value}deg\`;` ];
	if ( output.kind === "transformTranslate" ) {
		return [ `${name}.style.transform = \`translate(\${valueX}px, \${valueY}px)\`;` ];
	}
	if ( output.kind === "transformRotate" ) {
		return [ `${name}.style.transform = \`rotate(\${value}deg)\`;` ];
	}
	const [ xProperty, yProperty ] = output.properties;
	return [
		...( xProperty ? [ `${name}.style.setProperty("${xProperty}", \`\${valueX}px\`);` ] : [] ),
		...( yProperty ? [ `${name}.style.setProperty("${yProperty}", \`\${valueY}px\`);` ] : [] )
	];
};

const indent = ( lines: string[], depth: number ) =>
	lines.map( ( line ) => ( line ? `${"\t".repeat( depth )}${line}` : line ) );

const followerBlock = ( name: string, follower: ScriptFollower ) => {
	const element = follower.anchor.from === "parent" ? `${name}?.parentElement` : name;
	return [
		`if (${element}) {`,
		...indent(
			[
				...centerLine( name, follower.anchor ),
				...valueLines( follower.mapping ),
				...writeLines( name, follower.output )
			],
			1
		),
		"}"
	];
};

export const writePointerScript = ( rootSelector: string, followers: ScriptFollower[] ) => {
	if ( followers.length === 0 ) return "";
	const selectors = [ ...new Set( followers.map( ( { target } ) => target ) ) ];
	const names = variableNamesOf( selectors, [ "root", "follow", "pending", "queue" ] );
	const nameOf = new Map(
		selectors.map( ( selector, index ) => [ selector, names[index] ?? "part" ] )
	);
	const lookups = selectors.map( ( selector ) =>
		selector === ":scope"
			? `const ${nameOf.get( selector )} = root;`
			: `const ${nameOf.get( selector )} = root.querySelector(${JSON.stringify( selector )});`
	);
	const usesClamp = followers.some( ( { mapping } ) => mapping.kind === "linear" );
	return [
		"(() => {",
		...indent(
			[
				"const centerOf = (element, offsetX, offsetY) => {",
				"\tconst box = element.getBoundingClientRect();",
				"\treturn [box.left + box.width / 2 + offsetX, box.top + box.height / 2 + offsetY];",
				"};",
				...( usesClamp
					? [
						"const clamp = (value, low, high) => Math.min(Math.max(value, low), high);"
					]
					: [] ),
				`document.querySelectorAll(${JSON.stringify( rootSelector )}).forEach((root) => {`,
				...indent(
					[
						...lookups,
						"const follow = (x, y) => {",
						...indent(
							followers.flatMap( ( follower ) =>
								followerBlock( nameOf.get( follower.target ) ?? "part", follower )
							),
							1
						),
						"};",
						"let pending = null;",
						"const queue = (x, y) => {",
						"\tif (!pending) {",
						"\t\trequestAnimationFrame(() => {",
						"\t\t\tfollow(pending[0], pending[1]);",
						"\t\t\tpending = null;",
						"\t\t});",
						"\t}",
						"\tpending = [x, y];",
						"};",
						"window.addEventListener(\"pointermove\", (event) => queue(event.clientX, event.clientY), { passive: true });",
						"window.addEventListener(\"touchmove\", (event) => {",
						"\tconst touch = event.touches[0];",
						"\tif (touch) queue(touch.clientX, touch.clientY);",
						"}, { passive: true });"
					],
					1
				),
				"});"
			],
			1
		),
		"})();"
	]
		.join( "\n" );
};
