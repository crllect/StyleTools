type Sender = chrome.runtime.MessageSender;

export const isOwnSender = ( sender: Sender ) => sender.id === chrome.runtime.id;

export const isExtensionPage = ( sender: Sender ) =>
	isOwnSender( sender )
	&& sender.tab === undefined
	&& ( sender.url?.startsWith( chrome.runtime.getURL( "" ) ) ?? false );
