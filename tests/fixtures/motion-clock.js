window.clock = 0;
const tick = ( time ) => {
	window.clock = time;
	requestAnimationFrame( tick );
};
requestAnimationFrame( tick );
