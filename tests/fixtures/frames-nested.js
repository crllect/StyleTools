const nested = document.createElement( "iframe" );
nested.id = "nested";
nested.src = `${location.origin.replace( "127.0.0.1", "localhost" )}/frame-inner.html?nested`;
document.body.append( nested );
