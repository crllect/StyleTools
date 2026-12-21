import type { PixelEdges, PixelShot } from "../../shared/color/pixels";
import { runOnEngineHost } from "./engineHosts";
import { captureTab } from "./tabShots";

const shotsByTab = new Map<number, string>();

export const capturePixels = async ( tabId: number ): Promise<PixelShot | null> => {
	const { windowId, active } = await chrome.tabs.get( tabId );
	if ( !active ) return null;
	const image = await captureTab( windowId, { format: "png" } );
	shotsByTab.set( tabId, image );
	return { image };
};

export const findPixelEdges = async ( tabId: number ): Promise<PixelEdges | null> => {
	const image = shotsByTab.get( tabId );
	return image ? runOnEngineHost( "pixelEdges", { image } ) : null;
};

export const forgetPixels = ( tabId: number ) => shotsByTab.delete( tabId );
