const channelName = "styletools-library";

export const announceLibraryChange = () => {
	const channel = new BroadcastChannel( channelName );
	channel.postMessage( "changed" );
	channel.close();
};

export const onLibraryChange = ( listener: () => void ) => {
	new BroadcastChannel( channelName ).addEventListener( "message", listener );
};
