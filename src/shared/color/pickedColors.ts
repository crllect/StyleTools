const storageKey = "pickedColors";
const maxPicked = 5;
const hexColor = /^#[\da-f]{6}$/;

const pickedFrom = ( stored: unknown ): string[] =>
	Array.isArray( stored )
		? stored.filter( ( entry ): entry is string =>
			typeof entry === "string" && hexColor.test( entry )
		)
		: [];

export const readPickedColors = async () =>
	pickedFrom( ( await chrome.storage.local.get( storageKey ) )[storageKey] );

export const rememberPickedColor = async ( hex: string ) => {
	const color = hex.toLowerCase();
	if ( !hexColor.test( color ) ) return;
	const earlier = ( await readPickedColors() ).filter( ( entry ) => entry !== color );
	await chrome.storage.local.set( { [storageKey]: [ color, ...earlier ].slice( 0, maxPicked ) } );
};

export const watchPickedColors = ( onChange: ( colors: string[] ) => void ) => {
	const listener = (
		changes: Record<string, chrome.storage.StorageChange>,
		area: chrome.storage.AreaName
	) => {
		const change = changes[storageKey];
		if ( area === "local" && change ) onChange( pickedFrom( change.newValue ) );
	};
	chrome.storage.onChanged.addListener( listener );
	return () => chrome.storage.onChanged.removeListener( listener );
};
