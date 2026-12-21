import type { ColorScan } from "../../shared/color/colorScan";
import type { FrameClient } from "../frames/frameClient";
import { askFrame, withTimeout } from "../frames/frameClient";
import { scanColors } from "./colorScan";
import { mergeColorScans } from "./mergeColorScans";

const frameScanTimeoutMs = 2000;

export const scanColorsEverywhere = async (
	frames: FrameClient,
	isOurs: ( element: Element ) => boolean,
	countsOpacity: boolean
): Promise<ColorScan> => {
	const local = scanColors( isOurs, countsOpacity );
	const known = await frames.allFrames();
	const remote = await Promise.all(
		known.map( ( frame ) =>
			withTimeout(
				askFrame<"scanColors">( frame.token, { kind: "scanColors", countsOpacity } ),
				frameScanTimeoutMs
			)
		)
	);
	return mergeColorScans( [ local, ...remote.flatMap( ( scan ) => ( scan ? [ scan ] : [] ) ) ] );
};
