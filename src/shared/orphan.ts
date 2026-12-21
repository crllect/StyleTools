const checkMs = 1000;

export const isOrphaned = () => !globalThis.chrome?.runtime?.id;

export const onOrphaned = ( tearDown: () => void ) => {
	const timer = setInterval( () => {
		if ( !isOrphaned() ) return;
		clearInterval( timer );
		tearDown();
	}, checkMs );
};
