const canvas = document.getElementById( "stripes" );
const scale = window.devicePixelRatio || 1;
canvas.width = Math.round( 600 * scale );
canvas.height = Math.round( 300 * scale );
const context = canvas.getContext( "2d" );
const columnsPerBand = 250;
const bandStep = 30;

window.stripeColor = ( column ) => [
	column % columnsPerBand,
	Math.floor( column / columnsPerBand ) * bandStep,
	90
];

for ( let column = 0; column < canvas.width; column++ ) {
	const [ red, green, blue ] = window.stripeColor( column );
	context.fillStyle = `rgb(${red} ${green} ${blue})`;
	context.fillRect( column, 0, 1, canvas.height );
}
