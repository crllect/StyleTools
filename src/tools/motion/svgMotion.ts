import { findAcross } from "../../core/page/pageMotion";

export const smilSelector = "animate, animateTransform, animateMotion, set";

export type SvgDriver = { svg: SVGSVGElement; members: SVGSVGElement[] };

export type SvgFacts = {
	name: string;
	count: number;
	duration: number;
	delay: number;
	iterations: number | null;
};

const signatureAttributes = [
	"attributeName",
	"dur",
	"begin",
	"values",
	"from",
	"to",
	"path",
	"repeatCount"
];
const sameDriverMs = 50;
const clockUnits: Record<string, number> = { h: 3_600_000, min: 60_000, s: 1000, ms: 1 };

export const clockValueMs = ( text: string ): number | null => {
	const value = text.trim();
	const timecount = /^([+-]?\d*\.?\d+)(h|min|s|ms)?$/.exec( value );
	if ( timecount ) return Number( timecount[1] ) * ( clockUnits[timecount[2] ?? "s"] ?? 1000 );
	const clock = /^(?:(\d+):)?(\d{2}):(\d{2}(?:\.\d+)?)$/.exec( value );
	if ( !clock ) return null;
	const [ , hours = "0", minutes = "0", seconds = "0" ] = clock;
	return ( ( Number( hours ) * 60 + Number( minutes ) ) * 60 + Number( seconds ) ) * 1000;
};

export const beginDelayMs = ( begin: string | null ) =>
	Math.max( clockValueMs( ( begin ?? "0s" ).split( ";" )[0] ?? "" ) ?? 0, 0 );

export const repeatIterations = ( repeatCount: string | null, repeatDur: string | null ) => {
	if ( repeatCount?.trim() === "indefinite" || repeatDur?.trim() === "indefinite" ) return null;
	const count = Number( repeatCount ?? 1 );
	return Number.isFinite( count ) && count > 0 ? count : 1;
};

export const groupDrivers = <Item>(
	items: Item[],
	signatureOf: ( item: Item ) => string,
	timeOf: ( item: Item ) => number,
	toleranceMs = sameDriverMs
) => {
	const groups: { signature: string; time: number; items: Item[] }[] = [];
	for ( const item of items ) {
		const signature = signatureOf( item );
		const time = timeOf( item );
		const group = groups.find( ( candidate ) =>
			candidate.signature === signature && Math.abs( candidate.time - time ) <= toleranceMs
		);
		if ( group ) group.items.push( item );
		else groups.push( { signature, time, items: [ item ] } );
	}
	return groups.map( ( group ) => group.items );
};

const smilElementsOf = ( svg: SVGSVGElement ) => [
	...svg.querySelectorAll<SVGAnimationElement>( smilSelector )
];

const signatureOf = ( svg: SVGSVGElement ) =>
	smilElementsOf( svg )
		.map( ( animation ) =>
			[
				animation.localName,
				...signatureAttributes.map( ( name ) => animation.getAttribute( name ) ?? "" )
			]
				.join( "\u0001" )
		)
		.join( "\u0002" );

const currentTimeOf = ( svg: SVGSVGElement ) => svg.getCurrentTime() * 1000;

const simpleDurationOf = ( animation: SVGAnimationElement ) => {
	try {
		return animation.getSimpleDuration() * 1000;
	} catch {
		return 0;
	}
};

const nameOfSmil = ( animation: SVGAnimationElement ) =>
	animation.localName === "animateMotion"
		? "animateMotion"
		: animation.getAttribute( "attributeName" ) ?? animation.localName;

export const svgFactsOf = ( svg: SVGSVGElement ): SvgFacts => {
	const animations = smilElementsOf( svg );
	const names = new Set( animations.map( nameOfSmil ) );
	const count = animations.length;
	const iterations = animations.map( ( animation ) =>
		repeatIterations(
			animation.getAttribute( "repeatCount" ),
			animation.getAttribute( "repeatDur" )
		)
	);
	return {
		name: names.size === 1
			? [ ...names ][0] ?? ""
			: `${count} SVG animation${count === 1 ? "" : "s"}`,
		count,
		duration: Math.max( 0, ...animations.map( simpleDurationOf ) ),
		delay: beginDelayMs( animations[0]?.getAttribute( "begin" ) ?? null ),
		iterations: iterations.includes( null ) ? null : Math.max( 1, ...iterations.map( Number ) )
	};
};

const svgScrubLengthOf = ( facts: SvgFacts ) =>
	facts.iterations === null ? facts.duration : facts.duration * facts.iterations;

export const svgProgressOf = ( facts: SvgFacts, currentTime: number ) => {
	const length = svgScrubLengthOf( facts );
	if ( length <= 0 ) return 0;
	const elapsed = Math.max( currentTime - facts.delay, 0 );
	return facts.iterations === null
		? ( elapsed % length ) / length
		: Math.min( elapsed / length, 1 );
};

export const svgSeekMsOf = ( facts: SvgFacts, progress: number ) =>
	facts.delay + progress * svgScrubLengthOf( facts );

export const svgDrivers = ( roots: SVGSVGElement[] ): SvgDriver[] =>
	groupDrivers( roots, signatureOf, currentTimeOf ).flatMap( ( members ) => {
		const svg = members[0];
		return svg ? [ { svg, members } ] : [];
	} );

const outermostSvgOf = ( svg: SVGSVGElement | null ) => {
	let root = svg;
	while ( root?.ownerSVGElement ) root = root.ownerSVGElement;
	return root;
};

export const animatedSvgRoots = () => [
	...new Set(
		findAcross( smilSelector ).flatMap( ( animation ) => {
			const root = outermostSvgOf( animation.closest( "svg" ) );
			return root ? [ root ] : [];
		} )
	)
];
