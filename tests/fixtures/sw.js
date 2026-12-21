self.addEventListener( "install", () => self.skipWaiting() );
self.addEventListener( "message", ( event ) => {
	if ( event.data?.type === "SKIP_WAITING" ) self.skipWaiting();
} );
