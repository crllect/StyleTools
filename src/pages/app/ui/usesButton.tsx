import { createSignal, onCleanup } from "solid-js";
import { sendRequest } from "../../../shared/protocol";

export const UsesButton = (
	props: { count: number; isShown: boolean; onToggle: () => void }
) => (
	<button
		class="countButton"
		disabled={ props.count === 0 }
		aria-pressed={ props.isShown }
		onClick={ () => props.onToggle() }
		title={ props.isShown ? "Stop showing on page" : "Show on page" }
	>
		{ props.count } { props.count === 1 ? "use" : "uses" }
	</button>
);

export const createUsageToggle = ( tabId: () => number ) => {
	const [ shownKey, setShownKey ] = createSignal<string | null>( null );
	let shownTabId: number | null = null;
	const show = ( key: string | null, names: string[] ) => {
		shownTabId = tabId();
		setShownKey( key );
		void sendRequest( { type: "showTokenUsage", tabId: shownTabId, names } );
	};
	const toggle = ( key: string, names: string[] ) =>
		shownKey() === key ? show( null, [] ) : show( key, names );
	onCleanup( () => {
		if ( shownKey() && shownTabId !== null ) {
			void sendRequest( { type: "showTokenUsage", tabId: shownTabId, names: [] } );
		}
	} );
	return { isShown: ( key: string ) => shownKey() === key, toggle };
};
