type KeyFacts = Pick<
	KeyboardEvent,
	"key" | "code" | "keyCode" | "altKey" | "ctrlKey" | "metaKey" | "isComposing"
>;

const meaninglessKeys = new Set( [ "", "Unidentified", "Dead", "Process" ] );
const plainCharacter = /^[\x20-\x7e]$/;

export const isGarbledKey = (
	{ key, code, keyCode, altKey, ctrlKey, metaKey, isComposing }: KeyFacts
) => ( altKey || ctrlKey || metaKey )
	&& (
		isComposing
		|| keyCode === 229
		|| code === ""
		|| meaninglessKeys.has( key )
		|| ( altKey && key.length === 1 && !plainCharacter.test( key ) )
	);

const dropGarbled = ( event: KeyboardEvent ) => {
	if ( isGarbledKey( event ) ) event.stopImmediatePropagation();
};

export const guardForwardedKeys = () => {
	window.addEventListener( "keydown", dropGarbled, true );
	window.addEventListener( "keyup", dropGarbled, true );
};
