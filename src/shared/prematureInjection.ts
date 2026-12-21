export const prematureInjectionKey = "prematureInjection";

export const devtoolsSessionPortName = "style-tools-devtools-session";

export const readPrematureInjection = async () => {
	const stored = await chrome.storage.local.get( prematureInjectionKey );
	return stored[prematureInjectionKey] !== false;
};
