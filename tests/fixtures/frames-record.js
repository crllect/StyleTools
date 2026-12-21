window.announcements = [];
window.messages = [];
addEventListener( "message", ( event ) => {
	window.messages.push( JSON.stringify( event.data ) );
	if ( event.data && typeof event.data.styleToolsFrame === "string" ) {
		window.announcements.push( event.data.styleToolsFrame );
	}
} );
window.elapsedOnPageClock = async () => {
	const start = performance.now();
	await new Promise( ( resolve ) => setTimeout( resolve, 500 ) );
	return performance.now() - start;
};
