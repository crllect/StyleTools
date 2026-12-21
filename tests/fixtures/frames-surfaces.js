const frame = document.createElement( "iframe" );
frame.id = "surfaces";
frame.src = `${location.origin.replace( "localhost", "127.0.0.1" )}/frame-surfaces.html`;
document.body.append( frame );
