const cross = document.createElement( "iframe" );
cross.id = "cross";
cross.src = `${location.origin.replace( "localhost", "127.0.0.1" )}/frame-cross.html`;
document.body.append( cross );
