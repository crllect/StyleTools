window.announcements = [];
addEventListener( "message", ( event ) => {
	if ( event.data && typeof event.data.styleToolsFrame === "string" ) {
		window.announcements.push( event.data.styleToolsFrame );
	}
} );

const countInto = ( id ) => {
	const output = document.getElementById( id );
	return () => output.textContent = String( Number( output.textContent ) + 1 );
};

if ( document.getElementById( "ticks" ) ) {
	setInterval( countInto( "ticks" ), 20 );
}

if ( document.getElementById( "frames" ) ) {
	const countFrame = countInto( "frames" );
	const loop = () => {
		countFrame();
		requestAnimationFrame( loop );
	};
	requestAnimationFrame( loop );
}

const jsMenu = document.getElementById( "js-menu" );
if ( jsMenu ) {
	jsMenu.addEventListener( "mouseenter", () => jsMenu.classList.add( "open" ) );
	jsMenu.addEventListener( "mouseleave", () => setTimeout( () => jsMenu.classList.remove( "open" ), 50 ) );
}

document.addEventListener( "click", () => {
	document.body.dataset.clicks = String( Number( document.body.dataset.clicks ?? 0 ) + 1 );
} );

if ( document.getElementById( "button" ) ) {
	const frame = document.createElement( "iframe" );
	frame.src = `${location.origin.replace( "localhost", "127.0.0.1" )}/pause-frame.html`;
	document.body.append( frame );
}

if ( document.getElementById( "button" ) ) {
	const sourceCounts = {
		channel: 0,
		message: 0,
		idle: 0,
		fetch: 0,
		xhr: 0,
		worker: 0,
		broadcast: 0,
		resize: 0,
		mutation: 0
	};
	const problems = { xhrDoneTwice: 0, workerGaps: 0 };
	window.sourceCounts = sourceCounts;
	window.sourceProblems = problems;
	let sourcesRunning = false;
	let worker = null;

	const observed = document.createElement( "div" );
	observed.id = "observed";
	document.body.append( observed );
	new ResizeObserver( () => sourceCounts.resize += 1 ).observe( observed );
	new MutationObserver( () => sourceCounts.mutation += 1 ).observe( observed, { attributes: true } );
	window.touchObserved = () => {
		observed.style.width = `${observed.offsetWidth + 10}px`;
		observed.dataset.touches = String( Number( observed.dataset.touches ?? 0 ) + 1 );
	};

	const channel = new MessageChannel();
	channel.port1.onmessage = () => {
		sourceCounts.channel += 1;
		if ( sourcesRunning ) channel.port1.postMessage( "ping" );
	};
	channel.port2.onmessage = () => channel.port2.postMessage( "pong" );

	addEventListener( "message", ( event ) => {
		if ( event.data !== "pause-loop" ) return;
		sourceCounts.message += 1;
		if ( sourcesRunning ) postMessage( "pause-loop", "*" );
	} );

	const idleOptions = { timeout: 100 };
	const idle = () => {
		sourceCounts.idle += 1;
		if ( sourcesRunning ) requestIdleCallback( idle, idleOptions );
	};

	const fetchLoop = () =>
		fetch( "/dx.js?delay=100" ).then( ( response ) => response.text() ).then( () => {
			sourceCounts.fetch += 1;
			if ( sourcesRunning ) fetchLoop();
		} );

	const xhrLoop = () => {
		const request = new XMLHttpRequest();
		let finished = 0;
		request.onreadystatechange = () => {
			if ( request.readyState !== 4 ) return;
			finished += 1;
			if ( finished > 1 ) {
				problems.xhrDoneTwice += 1;
				return;
			}
			sourceCounts.xhr += 1;
			if ( sourcesRunning ) xhrLoop();
		};
		request.open( "GET", "/dx.js?delay=100" );
		request.send();
	};

	const sender = new BroadcastChannel( "pause-fixture" );
	const receiver = new BroadcastChannel( "pause-fixture" );
	receiver.onmessage = () => {
		sourceCounts.broadcast += 1;
		if ( sourcesRunning ) sender.postMessage( "tick" );
	};

	const workerSource = "let count = 0; setInterval( () => postMessage( count++ ), 50 );";

	window.startSources = () => {
		sourcesRunning = true;
		channel.port1.postMessage( "ping" );
		postMessage( "pause-loop", "*" );
		requestIdleCallback( idle, idleOptions );
		fetchLoop();
		xhrLoop();
		sender.postMessage( "tick" );
		let expected = 0;
		worker = new Worker( URL.createObjectURL( new Blob( [ workerSource ] ) ) );
		worker.onmessage = ( event ) => {
			if ( event.data !== expected ) problems.workerGaps += 1;
			expected = event.data + 1;
			sourceCounts.worker += 1;
		};
		window.touchObserved();
	};

	window.stopSources = () => {
		sourcesRunning = false;
		worker?.terminate();
	};

	window.subclassKeepsPrototype = () => {
		class Watcher extends IntersectionObserver {}
		const watcher = new Watcher( () => {} );
		return Object.getPrototypeOf( watcher ) === Watcher.prototype
			&& watcher instanceof IntersectionObserver
			&& watcher.constructor === Watcher;
	};

	window.addJoiningFrame = () => {
		const frame = document.createElement( "iframe" );
		frame.src = "/pause-frame.html?joined";
		frame.style.top = "420px";
		document.body.append( frame );
	};
}
