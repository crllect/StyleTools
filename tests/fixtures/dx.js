const mover = document.getElementById( "mover" );
const loop = ( time ) => {
	mover.style.transform = `translateX(${Math.round( ( time / 10 ) % 300 )}px)`;
	requestAnimationFrame( loop );
};
requestAnimationFrame( loop );
