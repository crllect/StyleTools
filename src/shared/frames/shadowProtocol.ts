export const openShadowRootsEventName = "st-open-shadow-roots";

export const shadowRootOpeningKey = "openShadowRoots";

export const switchShadowRootOpening = ( enabled: boolean ) => {
	document.dispatchEvent(
		new CustomEvent( openShadowRootsEventName, { detail: enabled ? "on" : "off" } )
	);
};

export const readShadowRootOpening = async () => {
	const stored = await chrome.storage.local.get( shadowRootOpeningKey );
	return stored[shadowRootOpeningKey] !== false;
};

export const rootModeQueryEventName = "st-shadow-root-mode";
