import { createSignal } from "solid-js";

const storageKey = "tabOrder";

export const orderedViews = <View extends string>( views: readonly View[], saved: unknown ) => {
	const known = Array.isArray( saved )
		? views.filter( ( view ) => saved.includes( view ) ).sort( ( a, b ) =>
			saved.indexOf( a ) - saved.indexOf( b )
		)
		: [];
	return [ ...known, ...views.filter( ( view ) => !known.includes( view ) ) ];
};

export const createTabOrder = <View extends string>( views: readonly View[] ) => {
	const [ order, setOrder ] = createSignal<View[]>( [ ...views ] );

	void chrome.storage.local.get( storageKey ).then( ( stored ) =>
		setOrder( orderedViews( views, stored[storageKey] ) )
	);

	const save = ( next: View[] ) => {
		setOrder( next );
		void chrome.storage.local.set( { [storageKey]: next } );
	};

	const move = ( view: View, to: number ) => {
		const rest = order().filter( ( other ) => other !== view );
		const index = Math.max( 0, Math.min( rest.length, to ) );
		save( [ ...rest.slice( 0, index ), view, ...rest.slice( index ) ] );
	};

	const reset = async () => {
		setOrder( [ ...views ] );
		await chrome.storage.local.remove( storageKey );
	};

	return { order, move, reset };
};
