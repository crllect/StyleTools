import { createSignal } from "solid-js";
import type { ColorFormat } from "../../shared/preferences";
import { effectiveColorFormat } from "../../shared/preferences";
import type { TabConnection } from "./connection";
import type { PreferenceStore } from "./preferences";

export const createColorFormatSession = (
	store: PreferenceStore,
	connection: TabConnection
) => {
	const [ override, setOverride ] = createSignal<ColorFormat | null>( null );
	const format = () => effectiveColorFormat( store.preferences().colorFormat, override() );
	const choose = ( next: ColorFormat | null ) => {
		setOverride( next );
		connection.colorFormat( next );
	};
	const forget = () => {
		setOverride( null );
		connection.colorFormat( null );
	};
	connection.colorFormat( null );
	return { override, format, choose, forget };
};

export type ColorFormatSession = ReturnType<typeof createColorFormatSession>;
