function slowWork() {
	const end = performance.now() + 300;
	while ( performance.now() < end ) {}
	performance.mark( "slow-work-done" );
	window.loadWasm();
}
document.getElementById( "work" ).addEventListener( "click", slowWork );
