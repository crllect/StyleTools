window.survivor = Math.random();
let count = 0;
setInterval( () => {
	count += 1;
	document.getElementById( "counter" ).textContent = String( count );
}, 200 );
window.scrolledAt = 0;
setInterval( () => {
	document.getElementById( "scroller" ).scrollTop += 20;
	window.scrolledAt = performance.timeOrigin + performance.now();
}, 300 );
