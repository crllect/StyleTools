const crossOrigin = location.origin.replace( "localhost", "127.0.0.1" );
for ( const id of [ "outer", "scaled" ] ) {
	const frame = document.createElement( "iframe" );
	frame.id = id;
	frame.src = `${crossOrigin}/frame-scroll.html`;
	document.body.append( frame );
}
