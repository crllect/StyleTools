export type HeldKeys = ReturnType<typeof createHeldKeys>;

export const createHeldKeys = () => {
	const held = new Set<string>();
	const listeners = new Set<() => void>();
	const notify = () => listeners.forEach( ( listener ) => listener() );

	const setHeld = ( key: string, isHeld: boolean ) => {
		if ( held.has( key ) === isHeld ) return;
		if ( isHeld ) held.add( key );
		else held.delete( key );
		notify();
	};

	window.addEventListener( "keydown", ( event ) => {
		if ( event.isTrusted ) setHeld( event.key, true );
	}, { capture: true } );
	window.addEventListener( "keyup", ( event ) => {
		if ( event.isTrusted ) setHeld( event.key, false );
	}, { capture: true } );
	const clear = () => {
		if ( held.size === 0 ) return;
		held.clear();
		notify();
	};

	return {
		isHeld: ( key: string ) => held.has( key ),
		hasAny: () => held.size > 0,
		setHeld,
		clear,
		onChange: ( listener: () => void ) => {
			listeners.add( listener );
			return () => listeners.delete( listener );
		}
	};
};
