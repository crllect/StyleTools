const frame = document.createElement( "iframe" );
frame.id = "recorded";
frame.src = `${location.origin.replace( "localhost", "127.0.0.1" )}/recording-frame.html`;
document.body.append( frame );
