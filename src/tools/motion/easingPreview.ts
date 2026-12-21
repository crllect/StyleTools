const sampleCount = 60;
const sampleDurationMs = 1000;

const sampleEasing = ( easing: string ) => {
	const effect = new KeyframeEffect( null, null, {
		duration: sampleDurationMs,
		easing,
		fill: "both"
	} );
	const animation = new Animation( effect, document.timeline );
	const samples = Array.from( { length: sampleCount + 1 }, ( _unused, index ) => {
		animation.currentTime = ( index / sampleCount ) * sampleDurationMs;
		return effect.getComputedTiming().progress ?? 0;
	} );
	animation.cancel();
	return samples;
};

export const safelySampleEasing = ( easing: string ) => {
	try {
		return sampleEasing( easing );
	} catch {
		return sampleEasing( "linear" );
	}
};
