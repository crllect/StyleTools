import { describe, expect, test } from "bun:test";
import { stillAssetsOf } from "../../src/core/capture/liveMedia";

const fakeMedia = ( localName: string ) => ( { localName } ) as unknown as Element;

const webpStill = "data:image/webp;base64,UklGRg==";
const pngStill = "data:image/png;base64,iVBORw0KGgo=";

describe("stillAssetsOf", () => {
	test("names stills after their element and points the markup at them", () => {
		const canvas = fakeMedia( "canvas" );
		const otherCanvas = fakeMedia( "canvas" );
		const video = fakeMedia( "video" );
		const frame = fakeMedia( "iframe" );
		const { pathOf, assets } = stillAssetsOf(
			new Map( [
				[ canvas, webpStill ],
				[ otherCanvas, webpStill ],
				[ video, webpStill ],
				[ frame, pngStill ]
			] )
		);
		expect( assets.map( ( { name } ) => name ) ).toEqual( [
			"canvas.webp",
			"canvas-2.webp",
			"video.webp",
			"frame.png"
		] );
		expect( pathOf.get( otherCanvas ) ).toBe( "assets/canvas-2.webp" );
		expect( assets[0] ).toMatchObject( {
			kind: "image",
			type: "image/webp",
			size: 4,
			source: "canvas still",
			data: webpStill
		} );
	});

	test("skips stills that aren't data URLs", () => {
		const { pathOf, assets } = stillAssetsOf(
			new Map( [ [ fakeMedia( "canvas" ), "https://example.com/still.png" ] ] )
		);
		expect( assets ).toEqual( [] );
		expect( pathOf.size ).toBe( 0 );
	});
});
