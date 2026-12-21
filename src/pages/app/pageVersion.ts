import { createEffect, createSignal, on } from "solid-js";

const maxVersionLength = 120;

export const readPageVersion = async ( tabId: number ) => {
	try {
		const [ injection ] = await chrome.scripting.executeScript( {
			target: { tabId },
			args: [ maxVersionLength ],
			func: ( maxLength: number ) =>
				document
					.querySelector( "meta[name='version' i]" )
					?.getAttribute( "content" )
					?.trim()
					.slice( 0, maxLength ) ?? ""
		} );
		return typeof injection?.result === "string" ? injection.result : "";
	} catch {
		return "";
	}
};

export type BuildLabelSource = { tabId: number; url: string; layerActive: boolean };

export const createBuildLabel = ( source: BuildLabelSource ) => {
	const [ label, setLabel ] = createSignal( "" );
	let filledLabel = "";
	const fill = async ( navigated: boolean ) => {
		if ( !source.layerActive ) return;
		const version = await readPageVersion( source.tabId );
		const current = label();
		if ( current !== filledLabel && !( navigated && current === "" ) ) return;
		filledLabel = version;
		setLabel( version );
	};
	createEffect(
		on(
			() => [ source.url, source.layerActive ] as const,
			( [ url, active ], previous ) => {
				if ( active ) void fill( previous !== undefined && previous[0] !== url );
			}
		)
	);
	return { label, setLabel, fill };
};

export type BuildLabel = ReturnType<typeof createBuildLabel>;
