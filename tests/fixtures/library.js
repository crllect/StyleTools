const savedRequestFrame = window.requestAnimationFrame.bind( window );
const savedNow = performance.now.bind( performance );
window.elapsedOnSavedClocks = () =>
	new Promise( ( resolve ) =>
		savedRequestFrame( ( first ) =>
			setTimeout(
				() => savedRequestFrame( ( second ) => resolve( second - first ) ),
				500
			)
		)
	);
window.elapsedOnSavedNow = async () => {
	const start = savedNow();
	await new Promise( ( resolve ) => setTimeout( resolve, 500 ) );
	return savedNow() - start;
};
