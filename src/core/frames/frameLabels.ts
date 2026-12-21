const hostnameOf = ( origin: string ) =>
	URL.canParse( origin ) ? new URL( origin ).hostname : origin;

const frameElementOf = ( view: Window ) => {
	try {
		return view.frameElement;
	} catch {
		return null;
	}
};

type Namer = ( element: Element ) => string;

const labelOf = ( view: Window, origin: string, shortNameOf: Namer ) => {
	const frame = frameElementOf( view );
	return frame ? shortNameOf( frame ) : hostnameOf( origin );
};

export const frameLabelHere = ( shortNameOf: Namer ) =>
	labelOf( window, location.origin, shortNameOf );

export const framePathHere = ( shortNameOf: Namer ) => {
	const origins = [ location.origin, ...location.ancestorOrigins ];
	const labels: string[] = [];
	let view: Window = window;
	for ( let depth = 0; view !== window.top && depth < origins.length - 1; depth++ ) {
		labels.unshift( labelOf( view, origins[depth] ?? "", shortNameOf ) );
		view = view.parent;
	}
	return labels;
};
