import { isRgbList } from "../../shared/engineJobs";
import { runOnEngineHost } from "./engineHosts";

export const describeColors = async ( colors: unknown ) => {
	if ( !isRgbList( colors ) ) throw new Error( "Malformed colors" );
	return runOnEngineHost( "describeColors", { colors } );
};
