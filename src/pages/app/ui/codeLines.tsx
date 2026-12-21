import { createEffect } from "solid-js";
import type { PreferenceStore } from "../preferences";
import { Check } from "./controls";

export const followCodeLines = ( store: PreferenceStore ) =>
	createEffect( () =>
		document.documentElement.classList.toggle( "wrapsCode", !store.preferences().scrollsCode )
	);

export const ScrollLinesCheck = ( props: { store: PreferenceStore } ) => (
	<Check
		label="Scroll long lines"
		checked={ props.store.preferences().scrollsCode }
		onChange={ ( scrolls ) => props.store.set( "scrollsCode", scrolls ) }
	/>
);
