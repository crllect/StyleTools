const checkEveryMs = 100;

export const createFocusLossWatch = ( onLost: () => void ) => {
	let interval: ReturnType<typeof setInterval> | undefined;

	const check = () => {
		if ( document.hasFocus() ) return;
		disarm();
		onLost();
	};

	const checkSoon = () => setTimeout( check, 0 );

	const disarm = () => {
		if ( interval === undefined ) return;
		clearInterval( interval );
		interval = undefined;
		window.removeEventListener( "blur", checkSoon );
	};

	const arm = () => {
		if ( interval !== undefined ) return;
		interval = setInterval( check, checkEveryMs );
		window.addEventListener( "blur", checkSoon );
	};

	return { arm, disarm };
};
