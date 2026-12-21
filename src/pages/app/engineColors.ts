import { createColorFormats } from "../../core/color/colorFormat";
import { runEngineJob } from "../../worker/client";

export const { formatColors, formatEvery } = createColorFormats( ( colors ) =>
	runEngineJob( "describeColors", { colors } )
);
