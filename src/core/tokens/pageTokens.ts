import type { FrameRect } from "../../shared/frames/frames";
import type { DocumentTokens, PageTokens, TokenScan } from "../../shared/tokens/tokens";
import { maxScannedFrames } from "../../shared/tokens/tokens";
import { mapRectBounds } from "../frames/affine";
import type { FrameClient } from "../frames/frameClient";
import { askFrame, withTimeout } from "../frames/frameClient";
import { placementMatrixOf } from "../frames/frameGeometry";

const frameScanTimeoutMs = 4000;
const usageTimeoutMs = 1000;

export const createPageTokenScan = ( frames: FrameClient, scanTop: () => Promise<TokenScan> ) => {
	let scannedFrames: string[] = [];

	const scanFrame = async ( token: string ): Promise<DocumentTokens | null> => {
		const answer = await withTimeout(
			askFrame( token, { kind: "scanTokens" } ),
			frameScanTimeoutMs
		);
		const path = frames.framePathOf( token );
		return answer
			? {
				frame: token,
				label: path.length > 0 ? path.join( " › " ) : answer.label,
				scan: answer.scan
			}
			: null;
	};

	const scan = async (): Promise<PageTokens> => {
		const [ top, known ] = await Promise.all( [ scanTop(), frames.allFrames() ] );
		const scanned = known.slice( 0, maxScannedFrames );
		const documents =
			( await Promise.all( scanned.map( ( { token } ) => scanFrame( token ) ) ) )
				.flatMap( ( document ) => ( document ? [ document ] : [] ) );
		scannedFrames = documents.flatMap( ( { frame } ) => ( frame ? [ frame ] : [] ) );
		return {
			url: location.href,
			documents: [ { frame: null, label: "", scan: top }, ...documents ],
			skippedFrames: known.length - scanned.length
		};
	};

	const usageIn = async ( token: string, names: string[] ): Promise<FrameRect[]> => {
		const [ placement, rects ] = await Promise.all( [
			frames.placementOf( token ),
			withTimeout( askFrame( token, { kind: "usageBoxes", names } ), usageTimeoutMs )
		] );
		if ( !placement || !rects ) return [];
		const matrix = placementMatrixOf( placement );
		return rects.map( ( rect ) => mapRectBounds( matrix, rect ) );
	};

	const usageRects = async ( names: string[] ) =>
		names.length === 0
			? []
			: ( await Promise.all( scannedFrames.map( ( token ) => usageIn( token, names ) ) ) )
				.flat();

	return { scan, usageRects };
};
