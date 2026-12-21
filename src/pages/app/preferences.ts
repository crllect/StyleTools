import { createSignal, onCleanup } from "solid-js";
import type { Preferences } from "../../shared/preferences";
import { defaultPreferences, loadPreferences, savePreferences, watchPreferences } from "../../shared/preferences";

export const createPreferences = () => {
	const [ preferences, setPreferences ] = createSignal<Preferences>( defaultPreferences );
	let pendingSaves = 0;
	void loadPreferences().then( setPreferences );
	onCleanup(
		watchPreferences( ( next ) => {
			if ( pendingSaves === 0 ) setPreferences( next );
		} )
	);
	const set = <Key extends keyof Preferences>( key: Key, value: Preferences[Key] ) => {
		const next = { ...preferences(), [key]: value };
		setPreferences( next );
		pendingSaves++;
		void savePreferences( next ).finally( () => {
			pendingSaves--;
		} );
	};
	return { preferences, set };
};

export type PreferenceStore = ReturnType<typeof createPreferences>;
