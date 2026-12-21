import type { FrameRect } from "../../shared/frames/frames";
import type { TokenScan } from "../../shared/tokens/tokens";
import type { Overlay } from "../overlay/overlay";
import { drawLabel, overlayColors } from "../overlay/overlayDrawing";
import type { TokenUsage } from "./scan";
import { scanTokens } from "./scan";

const layerName = "token-usage";
const labelGap = 10;

export const createTokenUsageHighlight = ( overlay: Overlay, host: HTMLElement ) => {
	let usage: TokenUsage = new Map();
	let shown: { name: string; elements: Element[]; frameRects: FrameRect[] } | null = null;

	const shownRects = (): FrameRect[] => [
		...( shown?.elements ?? [] )
			.filter( ( element ) => element.isConnected )
			.map( ( element ) => element.getBoundingClientRect() ),
		...shown?.frameRects ?? []
	];

	const draw = ( context: CanvasRenderingContext2D ) => {
		if ( !shown ) return;
		context.strokeStyle = overlayColors.distance;
		context.lineWidth = 2;
		context.setLineDash( [ 4, 3 ] );
		const rects = shownRects();
		for ( const { left, top, width, height } of rects ) {
			context.strokeRect( left, top, width, height );
		}
		const [ first ] = rects;
		if ( first ) {
			drawLabel(
				context,
				shown.name,
				first.left + first.width / 2,
				first.top - labelGap,
				overlayColors.distance
			);
		}
	};

	const clear = () => {
		if ( !shown ) return false;
		shown = null;
		overlay.removeLayer( layerName );
		return true;
	};

	const show = ( names: string[], frameRects: FrameRect[] = [] ) => {
		const elements = [
			...new Set( names.flatMap( ( name ) => [ ...usage.get( name ) ?? [] ] ) )
		];
		const count = elements.length + frameRects.length;
		if ( count === 0 ) {
			clear();
			return 0;
		}
		shown = {
			name: names.length === 1 ? names[0] ?? "" : `${names.length} variables`,
			elements,
			frameRects
		};
		elements[0]?.scrollIntoView( { block: "center", inline: "nearest" } );
		overlay.setLayer( layerName, draw );
		return count;
	};

	const scan = async (): Promise<TokenScan> => {
		clear();
		const scanned = await scanTokens( ( element ) => element === host );
		usage = scanned.usage;
		return scanned.scan;
	};

	return { scan, show, clear };
};
