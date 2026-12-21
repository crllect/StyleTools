document.getElementById( "waapi" ).animate(
	[ { transform: "translateX(0)" }, { transform: "translateX(300px)" } ],
	{ duration: 3000, iterations: Infinity, id: "waapi-slide" }
);

window.tween = gsap.to( "#tween", { x: 300, duration: 5, repeat: -1, ease: "none" } );

const canvas = document.getElementById( "gl" );
const gl = canvas.getContext( "webgl" );
window.glTime = 0;
window.hasWebGl = Boolean( gl );
window.lastFrameDelta = 0;
window.lowestFrameDelta = Infinity;

const draw = ( time ) => {
	window.lastFrameDelta = time - window.glTime;
	window.lowestFrameDelta = Math.min( window.lowestFrameDelta, window.lastFrameDelta );
	window.glTime = time;
	if ( gl ) {
		const phase = ( time / 1000 ) % 1;
		gl.clearColor( phase, 0.3, 1 - phase, 1 );
		gl.clear( gl.COLOR_BUFFER_BIT );
	}
	requestAnimationFrame( draw );
};
requestAnimationFrame( draw );
