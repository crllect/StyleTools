const scale = window.devicePixelRatio || 1;
const squareSize = 100;
const squareTop = 100;
const travel = 500;
const step = 2;

const sized = ( canvas ) => {
	canvas.width = Math.round( 600 * scale );
	canvas.height = Math.round( 300 * scale );
	return canvas;
};

const flat = sized( document.getElementById( "flat" ) ).getContext( "2d" );
const gl = sized( document.getElementById( "gl" ) ).getContext( "webgl", {
	preserveDrawingBuffer: false
} );

const positions = { flat: 0, gl: 0 };
const stoppedAt = { flat: null, gl: null };

const drawFlat = ( left ) => {
	flat.fillStyle = "#ffffff";
	flat.fillRect( 0, 0, flat.canvas.width, flat.canvas.height );
	flat.fillStyle = "#111827";
	flat.fillRect( left * scale, squareTop * scale, squareSize * scale, squareSize * scale );
};

const drawGl = ( left ) => {
	const height = gl.drawingBufferHeight;
	gl.disable( gl.SCISSOR_TEST );
	gl.clearColor( 1, 1, 1, 1 );
	gl.clear( gl.COLOR_BUFFER_BIT );
	gl.enable( gl.SCISSOR_TEST );
	gl.scissor(
		Math.round( left * scale ),
		Math.round( height - ( squareTop + squareSize ) * scale ),
		Math.round( squareSize * scale ),
		Math.round( squareSize * scale )
	);
	gl.clearColor( 0.07, 0.09, 0.15, 1 );
	gl.clear( gl.COLOR_BUFFER_BIT );
};

const advance = ( name ) => {
	positions[name] = stoppedAt[name] ?? ( positions[name] + step ) % travel;
	return positions[name];
};

const frame = () => {
	drawFlat( advance( "flat" ) );
	drawGl( advance( "gl" ) );
	requestAnimationFrame( frame );
};
requestAnimationFrame( frame );

window.stopSquares = ( left ) => {
	stoppedAt.flat = left;
	stoppedAt.gl = left;
};
