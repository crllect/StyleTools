export const capturePointer = ( element: Element, pointerId: number ) => {
	if ( document.pointerLockElement ) return false;
	try {
		element.setPointerCapture( pointerId );
		return true;
	} catch {
		return false;
	}
};

export const lockPointer = ( element: Element ) => {
	try {
		void element.requestPointerLock()?.catch( () => {} );
	} catch {
		return;
	}
};
