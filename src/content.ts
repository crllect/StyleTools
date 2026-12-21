import { sendRequest } from "./shared/protocol";
import { removeOrphanedHosts } from "./ui/host";
import { mountStyleTools } from "./ui/mount";

declare global {
	interface Window {
		styleTools?: {
			show: () => void;
			hasPixels: () => Promise<boolean>;
		};
	}
}

type Mounted = Awaited<ReturnType<typeof mountStyleTools>>;

const maxReasonLength = 300;

const reasonOf = ( error: unknown ) =>
	( error instanceof Error ? error.message : String( error ) ).slice( 0, maxReasonLength );

const reportFailure = ( error: unknown ) => {
	delete window.styleTools;
	removeOrphanedHosts();
	void sendRequest( { type: "layerFailed", reason: reasonOf( error ) } );
};

const startStyleTools = () => {
	const mounted = Promise.resolve().then( () => mountStyleTools() );
	const settled = mounted.then( ( runtime ): Mounted | null => runtime, ( error: unknown ) => {
		reportFailure( error );
		return null;
	} );
	window.styleTools = {
		show: () => void settled.then( ( runtime ) => runtime?.show() ),
		hasPixels: async () => ( await settled )?.hasPixels() ?? false
	};
};

if ( window.styleTools ) {
	window.styleTools.show();
} else {
	startStyleTools();
}
