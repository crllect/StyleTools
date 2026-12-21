import { dataUrlOf } from "../../../shared/dataUrl";
import type { PixelSource, ViewportShot } from "../../color/pixels";
import { allShadowRoots, parentAcrossShadows } from "../../frames/shadowRoots";
import { overrideInlineStyle } from "../../styles/inlineStyle";
import type { FixedAnchor, ShotTile } from "./shotPlan";
import { anchorOf, hasMovedWithScroll, isShownInTile, maxShotSide, scrollStopsOf, tileOf } from "./shotPlan";

export type FullPageShot = { image: string; height: number };

type Shooter = Pick<PixelSource, "shootViewport" | "withUiHidden">;

type FixedElement = { element: Element; anchor: FixedAnchor };

const scrollingOverflow = /auto|scroll|hidden|overlay/;

const allPageElements = ( isOurs: ( element: Element ) => boolean ) =>
	[ document, ...allShadowRoots() ]
		.flatMap( ( root ) => [ ...root.querySelectorAll( "*" ) ] )
		.filter( ( element ) => !isOurs( element ) );

const scrollsWithDocument = ( element: Element ) => {
	for (
		let parent = parentAcrossShadows( element );
		parent && parent !== document.documentElement && parent !== document.body;
		parent = parentAcrossShadows( parent )
	) {
		const { overflowX, overflowY } = getComputedStyle( parent );
		if ( scrollingOverflow.test( overflowY ) || scrollingOverflow.test( overflowX ) ) {
			return false;
		}
	}
	return true;
};

const scrollPageTo = ( top: number ) => {
	window.scrollTo( { left: 0, top, behavior: "instant" } );
	return window.scrollY;
};

const flattenSticky = ( elements: Element[] ) =>
	elements
		.filter( ( element ) => scrollsWithDocument( element ) )
		.map( ( element ) => overrideInlineStyle( element, { position: "static" } ) );

const stopSnapping = ( scroller: Element ) =>
	getComputedStyle( scroller ).scrollSnapType === "none"
		? () => {}
		: overrideInlineStyle( scroller, { "scroll-snap-type": "none" } );

const viewportFixedOf = (
	candidates: Element[],
	secondStop: number | undefined
): FixedElement[] => {
	const viewport = {
		width: document.documentElement.clientWidth,
		height: document.documentElement.clientHeight
	};
	const firstBoxes = candidates.map( ( element ) => element.getBoundingClientRect() );
	if ( secondStop === undefined ) return [];
	scrollPageTo( secondStop );
	const fixed = candidates.flatMap( ( element, index ) => {
		const box = firstBoxes[index];
		if ( !box || box.width === 0 || box.height === 0 ) return [];
		if ( hasMovedWithScroll( box.top, element.getBoundingClientRect().top ) ) return [];
		return [ { element, anchor: anchorOf( box, viewport ) } ];
	} );
	scrollPageTo( 0 );
	return fixed;
};

const createVisibility = () => {
	const hidden = new Map<Element, () => void>();
	const show = ( element: Element, isShown: boolean ) => {
		const restore = hidden.get( element );
		if ( isShown && restore ) {
			restore();
			hidden.delete( element );
		}
		if ( !isShown && !restore ) {
			hidden.set( element, overrideInlineStyle( element, { visibility: "hidden" } ) );
		}
	};
	const restoreAll = () => {
		for ( const restore of hidden.values() ) restore();
		hidden.clear();
	};
	return { show, restoreAll };
};

const encodedPng = async ( canvas: OffscreenCanvas ) => {
	const blob = await canvas.convertToBlob( { type: "image/png" } );
	return dataUrlOf( blob.type, new Uint8Array( await blob.arrayBuffer() ) );
};

const croppedCanvas = ( canvas: OffscreenCanvas, rows: number ) => {
	if ( rows === canvas.height ) return canvas;
	const cropped = new OffscreenCanvas( canvas.width, rows );
	cropped.getContext( "2d" )?.drawImage( canvas, 0, 0 );
	return cropped;
};

const createStitcher = () => {
	let canvas: OffscreenCanvas | null = null;
	let scale = 1;
	let rows = 0;

	const place = ( shot: ViewportShot, tile: ShotTile, limit: number ) => {
		if ( !canvas ) {
			scale = shot.scale;
			canvas = new OffscreenCanvas(
				Math.max(
					1,
					Math.min(
						shot.image.width,
						Math.round( document.documentElement.clientWidth * scale )
					)
				),
				Math.max( 1, limit )
			);
		}
		canvas.getContext( "2d" )?.putImageData(
			shot.image,
			0,
			tile.targetTop - tile.sourceTop,
			0,
			tile.sourceTop,
			canvas.width,
			tile.rows
		);
		rows = tile.targetTop + tile.rows;
	};

	const finish = async (): Promise<FullPageShot | null> =>
		canvas && rows > 0
			? {
				image: await encodedPng( croppedCanvas( canvas, rows ) ),
				height: Math.round( rows / scale )
			}
			: null;

	return { place, finish };
};

const shootTiles = async (
	pixels: Shooter,
	isOurs: ( element: Element ) => boolean,
	stitcher: ReturnType<typeof createStitcher>
) => {
	const scroller = document.scrollingElement ?? document.documentElement;
	const { scrollX, scrollY } = window;
	const elements = allPageElements( isOurs );
	const positioned = elements.map( ( element ) => ( {
		element,
		position: getComputedStyle( element ).position
	} ) );
	const visibility = createVisibility();
	const restoreSnapping = stopSnapping( scroller );
	const restoreSticky = flattenSticky(
		positioned.filter( ( { position } ) => position === "sticky" ).map( ( { element } ) =>
			element
		)
	);
	try {
		const viewportHeight = document.documentElement.clientHeight;
		const documentHeight = scroller.scrollHeight;
		const stops = scrollStopsOf(
			documentHeight,
			viewportHeight,
			Math.floor( maxShotSide / ( window.devicePixelRatio || 1 ) )
		);
		scrollPageTo( 0 );
		const fixed = viewportFixedOf(
			positioned.filter( ( { position } ) => position === "fixed" ).map( ( { element } ) =>
				element
			),
			stops[1]
		);
		let covered = 0;
		for ( const [ index, stop ] of stops.entries() ) {
			for ( const { element, anchor } of fixed ) {
				visibility.show( element, isShownInTile( anchor, index, stops.length ) );
			}
			const scrolledTop = scrollPageTo( stop );
			const shot = await pixels.shootViewport();
			if ( !shot ) break;
			const limit = Math.min( Math.round( documentHeight * shot.scale ), maxShotSide );
			const tile = tileOf( {
				top: Math.round( scrolledTop * shot.scale ),
				rows: Math.min( shot.image.height, Math.round( viewportHeight * shot.scale ) ),
				covered,
				limit
			} );
			if ( !tile ) continue;
			stitcher.place( shot, tile, limit );
			covered = tile.targetTop + tile.rows;
		}
	} finally {
		visibility.restoreAll();
		for ( const restore of restoreSticky ) restore();
		restoreSnapping();
		window.scrollTo( { left: scrollX, top: scrollY, behavior: "instant" } );
	}
};

export const shootFullPage = async (
	pixels: Shooter,
	isOurs: ( element: Element ) => boolean
): Promise<FullPageShot | null> => {
	const stitcher = createStitcher();
	await pixels.withUiHidden( () => shootTiles( pixels, isOurs, stitcher ) );
	return stitcher.finish();
};
