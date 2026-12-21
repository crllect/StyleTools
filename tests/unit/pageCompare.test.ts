import { describe, expect, test } from "bun:test";
import { diffPixels } from "../../src/library/pixelDiff";
import type { ElementBox, PageElement, PageElements } from "../../src/shared/capture/pageCompare";
import { diffElements, diffRules } from "../../src/shared/capture/pageCompare";

const properties = [ "color", "padding-top" ];

type Spec = {
	parent: number;
	signature: string;
	box: ElementBox;
	style?: string[];
	text?: string;
};

const pageOf = ( specs: Spec[] ): PageElements => {
	const styles: string[][] = [];
	const elements = specs.map(
		( { parent, signature, box, style = [ "black", "0px" ], text = "" } ): PageElement => {
			styles.push( style );
			return {
				parent,
				tag: signature.split( /[#.]/ )[0] ?? signature,
				signature,
				label: signature,
				box,
				style: styles.length - 1,
				text
			};
		}
	);
	return { properties, styles, elements, truncated: false };
};

const base: Spec[] = [
	{ parent: -1, signature: "html", box: [ 0, 0, 1200, 900 ] },
	{ parent: 0, signature: "body", box: [ 0, 0, 1200, 900 ] },
	{ parent: 1, signature: "header.top", box: [ 0, 0, 1200, 80 ] },
	{ parent: 2, signature: "a.logo", box: [ 20, 20, 100, 40 ], text: "Logo" },
	{ parent: 1, signature: "main", box: [ 0, 80, 1200, 600 ] },
	{ parent: 4, signature: "h1", box: [ 20, 100, 600, 48 ], text: "Hello" },
	{ parent: 4, signature: "p", box: [ 20, 160, 600, 60 ], text: "Body" }
];

const withChanges = ( change: ( specs: Spec[] ) => Spec[] ) =>
	pageOf( change( structuredClone( base ) ) );

describe("diffElements", () => {
	test("identical pages have no changes", () => {
		expect( diffElements( pageOf( base ), pageOf( base ) ) ).toEqual( [] );
	});

	test("an inserted element is added once and its siblings move", () => {
		const after = withChanges( ( specs ) => {
			const moved = specs.map( ( spec ) =>
				spec.signature === "p" ? { ...spec, box: [ 20, 240, 600, 60 ] as ElementBox } : spec
			);
			return [
				...moved.slice( 0, 6 ),
				{ parent: 4, signature: "div.banner", box: [ 20, 160, 600, 70 ] },
				...moved.slice( 6 )
			];
		} );
		const changes = diffElements( pageOf( base ), after );
		expect( changes.map( ( { kind, label } ) => [ kind, label ] ) ).toEqual( [
			[ "added", "div.banner" ],
			[ "moved", "p" ]
		] );
		expect( changes[1]?.detail ).toBe( "0, 80" );
	});

	test("children of a moved parent are not listed as moved", () => {
		const after = withChanges( ( specs ) =>
			specs.map( ( spec, index ) =>
				index >= 4
					? {
						...spec,
						box: [
							spec.box[0],
							spec.box[1] + 30,
							spec.box[2],
							spec.box[3]
						] as ElementBox
					}
					: spec
			)
		);
		expect( diffElements( pageOf( base ), after ).map( ( { label } ) => label ) ).toEqual( [
			"main"
		] );
	});

	test("restyled, resized and retexted elements name what changed", () => {
		const after = withChanges( ( specs ) =>
			specs.map( ( spec ) => {
				if ( spec.signature === "h1" ) {
					return { ...spec, style: [ "red", "0px" ], text: "Hi" };
				}
				if ( spec.signature === "a.logo" ) {
					return { ...spec, box: [ 20, 20, 120, 40 ] as ElementBox };
				}
				return spec;
			} )
		);
		const changes = diffElements( pageOf( base ), after );
		expect( changes.map( ( { kind, label } ) => [ kind, label ] ) ).toEqual( [
			[ "restyled", "h1" ],
			[ "resized", "a.logo" ],
			[ "text", "h1" ]
		] );
		expect( changes[0]?.styles ).toEqual( [ {
			property: "color",
			before: "black",
			after: "red"
		} ] );
		expect( changes[1]?.detail ).toBe( "100 x 40 to 120 x 40" );
	});

	test("a class change on the same element is a restyle, not a swap", () => {
		const after = withChanges( ( specs ) =>
			specs.map( ( spec ) =>
				spec.signature === "p"
					? { ...spec, signature: "p.lead", style: [ "gray", "0px" ] }
					: spec
			)
		);
		expect( diffElements( pageOf( base ), after ).map( ( { kind } ) => kind ) ).toEqual( [
			"restyled"
		] );
	});

	test("a removed subtree is listed once", () => {
		const after = withChanges( ( specs ) =>
			specs.slice( 0, 2 ).concat( specs.slice( 4 ) ).map( ( spec ) => ( {
				...spec,
				parent: spec.parent >= 4 ? spec.parent - 2 : spec.parent
			} ) )
		);
		expect(
			diffElements( pageOf( base ), after ).map( ( { kind, label } ) => [ kind, label ] )
		)
			.toEqual( [ [ "removed", "header.top" ] ] );
	});
});

describe("diffRules", () => {
	test("pairs changed rules by selector and lists the rest", () => {
		const changes = diffRules(
			[
				{ key: ".a", text: "color: red;" },
				{ key: ".gone", text: "margin: 0px;" },
				{ key: "@media (width > 600px) .b", text: "padding: 4px;" }
			],
			[
				{ key: ".a", text: "color: blue;" },
				{ key: "@media (width > 600px) .b", text: "padding: 4px;" },
				{ key: ".new", text: "gap: 8px;" }
			]
		);
		expect( changes ).toEqual( [
			{ kind: "changed", key: ".a", before: "color: red;", after: "color: blue;" },
			{ kind: "removed", key: ".gone", before: "margin: 0px;", after: "" },
			{ kind: "added", key: ".new", before: "", after: "gap: 8px;" }
		] );
	});
});

const solid = ( width: number, height: number, value: number ) => ( {
	width,
	height,
	data: new Uint8ClampedArray( width * height * 4 ).fill( value )
} );

const paint = (
	image: ReturnType<typeof solid>,
	{ left, top, width, height }: { left: number; top: number; width: number; height: number },
	value: number
) => {
	for ( let y = top; y < top + height; y++ ) {
		for ( let x = left; x < left + width; x++ ) {
			image.data.fill( value, ( y * image.width + x ) * 4, ( y * image.width + x ) * 4 + 4 );
		}
	}
	return image;
};

describe("diffPixels", () => {
	test("outlines exactly the changed regions", () => {
		const before = solid( 200, 120, 255 );
		const after = paint(
			paint( solid( 200, 120, 255 ), { left: 10, top: 12, width: 30, height: 20 }, 0 ),
			{ left: 120, top: 70, width: 40, height: 30 },
			0
		);
		const diff = diffPixels( before, after );
		expect( diff.regions ).toEqual( [
			{ left: 10, top: 12, width: 30, height: 20 },
			{ left: 120, top: 70, width: 40, height: 30 }
		] );
		expect( diff.changed ).toBe( 30 * 20 + 40 * 30 );
	});

	test("small differences under the tolerance are ignored", () => {
		const after = paint(
			solid( 64, 64, 255 ),
			{ left: 0, top: 0, width: 64, height: 64 },
			245
		);
		expect( diffPixels( solid( 64, 64, 255 ), after ).regions ).toEqual( [] );
	});

	test("an area only one image covers counts as changed", () => {
		const diff = diffPixels( solid( 40, 40, 255 ), solid( 40, 48, 255 ) );
		expect( diff.regions ).toEqual( [ { left: 0, top: 40, width: 40, height: 8 } ] );
	});
});
