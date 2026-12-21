const frame = document.createElement( "iframe" );
frame.id = "motion";
frame.src = `${location.origin.replace( "localhost", "127.0.0.1" )}/frame-motion.html`;
document.body.append( frame );
