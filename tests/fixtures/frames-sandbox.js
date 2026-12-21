const crossOrigin = location.origin.replace( "localhost", "127.0.0.1" );
const sources = {
	same: { src: "/frame-sandbox.html" },
	cross: { src: `${crossOrigin}/frame-sandbox.html` },
	srcdoc: { srcdoc: null }
};
const sandboxes = { none: "", sameOrigin: "allow-same-origin", scripts: "allow-scripts" };

const loadSrcdoc = async () => ( await fetch( "/frame-sandbox.html" ) ).text();

const build = async () => {
	const srcdoc = await loadSrcdoc();
	for ( const [ sandboxName, sandbox ] of Object.entries( sandboxes ) ) {
		for ( const [ sourceName, source ] of Object.entries( sources ) ) {
			const frame = document.createElement( "iframe" );
			frame.id = `${sandboxName}-${sourceName}`;
			frame.name = frame.id;
			frame.setAttribute( "sandbox", sandbox );
			if ( source.src ) frame.src = source.src;
			else frame.srcdoc = srcdoc;
			document.body.append( frame );
		}
	}
	window.framesBuilt = true;
};

void build();
