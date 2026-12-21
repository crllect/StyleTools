import { describe, expect, test } from "bun:test";
import { bundleFilesOf, withAssetImports } from "../../src/gallery/codeBundle";
import type { EntryContent, LibraryEntry, LoadedEntry } from "../../src/library/model";
import type { CaptureAsset, ComponentCapture } from "../../src/shared/capture/components";
import type { ZipEntry } from "../../src/shared/zip";

const assetOf = ( name: string, data = "data:image/png;base64,AAEC" ): CaptureAsset => ( {
	name,
	kind: "image",
	type: "image/png",
	size: 3,
	source: `https://example.com/${name}`,
	data
} );

const contentOf = ( content: Partial<EntryContent> ): EntryContent => ( {
	html: "",
	css: "",
	component: null,
	screen: null,
	tokens: null,
	recording: null,
	page: null,
	...content
} );

const componentOf = (
	name: string,
	react: string,
	assets: CaptureAsset[] = [],
	js = ""
): LoadedEntry => ( {
	entry: { name, kind: "component" } as LibraryEntry,
	content: contentOf( {
		component: {
			name,
			assets,
			code: {
				html: "<div class=\"card\"><img src=\"assets/logo.png\"></div>",
				css: ".card {\n\tbackground: url(\"assets/bg.png\");\n}",
				react,
				tailwind: "",
				tailwindReact: "",
				theme: "",
				js
			}
		} as ComponentCapture
	} )
} );

const textOf = ( files: ZipEntry[], name: string ) => {
	const file = files.find( ( entry ) => entry.name === name );
	return file ? new TextDecoder().decode( file.data ) : undefined;
};

describe("code bundle", () => {
	test("turns asset paths in JSX into imports", () => {
		const { imports, react } = withAssetImports(
			[
				"export const Card = ( props ) => (",
				"\t<div className=\"card\" style={{ backgroundImage: \"url(\\\"assets/bg.png\\\")\" }} {...props}>",
				"\t\t<img src=\"assets/logo.png\" srcSet=\"assets/logo.png 1x, assets/logo-2.png 2x\" alt=\"Logo\" />",
				"\t</div>",
				");"
			]
				.join( "\n" ),
			[
				assetOf( "logo.png" ),
				assetOf( "logo-2.png" ),
				assetOf( "bg.png" ),
				assetOf( "unused.png" )
			]
		);
		expect( imports ).toEqual( [
			"import logoUrl from \"./assets/logo.png\";",
			"import logo2Url from \"./assets/logo-2.png\";",
			"import bgUrl from \"./assets/bg.png\";"
		] );
		expect( react ).toContain( "src={logoUrl}" );
		expect( react ).toContain( "srcSet={`${logoUrl} 1x, ${logo2Url} 2x`}" );
		expect( react ).toContain( "backgroundImage: `url(\"${bgUrl}\")`" );
		expect( react ).toContain( "alt=\"Logo\"" );
	});

	test("names that would clash or start with a digit stay valid", () => {
		const { imports } = withAssetImports(
			"export const A = () => <img src=\"assets/2x.png\" srcSet=\"assets/logo.svg, assets/logo.png\" />;",
			[ assetOf( "2x.png" ), assetOf( "logo.svg" ), assetOf( "logo.png" ) ]
		);
		expect( imports ).toEqual( [
			"import asset2xUrl from \"./assets/2x.png\";",
			"import logoUrl from \"./assets/logo.svg\";",
			"import logoUrl2 from \"./assets/logo.png\";"
		] );
	});

	test("writes one folder per component with an index", () => {
		const files = bundleFilesOf( [
			componentOf(
				"Pricing card",
				"export const PricingCard = ( props ) => (\n\t<img src=\"assets/logo.png\" />\n);\n",
				[
					assetOf( "logo.png" ),
					assetOf( "bg.png" )
				]
			),
			componentOf(
				"Pricing card",
				"export const PricingCard = ( props ) => (\n\t<div />\n);\n",
				[],
				"console.log( 1 );"
			),
			{
				entry: { name: "Tokens", kind: "tokens" } as LibraryEntry,
				content: contentOf( {
					tokens: [ {
						name: "--brand",
						path: [ "brand" ],
						type: "color",
						value: "#3366ff",
						resolved: "#3366ff",
						hex: "#3366ff",
						pixels: null,
						modes: [],
						usage: 1,
						source: "variable",
						hiddenBy: null
					} ]
				} )
			}
		], { optimized: true } );
		expect( files.map( ( { name } ) => name ) ).toEqual( [
			"pricing-card/pricing-card.css",
			"pricing-card/pricing-card.html",
			"pricing-card/assets/logo.png",
			"pricing-card/assets/bg.png",
			"pricing-card/PricingCard.jsx",
			"pricing-card-2/pricing-card-2.css",
			"pricing-card-2/pricing-card-2.html",
			"pricing-card-2/pricing-card-2.js",
			"pricing-card-2/PricingCard2.jsx",
			"index.js",
			"tokens.css",
			"tokens.json"
		] );
		expect( textOf( files, "pricing-card/PricingCard.jsx" ) ).toBe(
			"import \"./pricing-card.css\";\nimport logoUrl from \"./assets/logo.png\";\n\nexport const PricingCard = ( props ) => (\n\t<img src={logoUrl} />\n);\n"
		);
		expect( textOf( files, "pricing-card-2/PricingCard2.jsx" ) ).toStartWith(
			"import \"./pricing-card-2.css\";\n\nexport const PricingCard2 = "
		);
		expect( textOf( files, "index.js" ) ).toBe(
			"export { PricingCard } from \"./pricing-card/PricingCard.jsx\";\nexport { PricingCard2 } from \"./pricing-card-2/PricingCard2.jsx\";\n"
		);
		expect( textOf( files, "pricing-card-2/pricing-card-2.html" ) ).toContain(
			"<link rel=\"stylesheet\" href=\"pricing-card-2.css\">"
		);
		expect( textOf( files, "pricing-card-2/pricing-card-2.html" ) ).toContain(
			"<script src=\"pricing-card-2.js\"></script>"
		);
		expect( files.find( ( { name } ) => name === "pricing-card/assets/logo.png" )?.data )
			.toEqual(
				new Uint8Array( [ 0, 1, 2 ] )
			);
		expect( textOf( files, "tokens.css" ) ).toContain( "--brand" );
	});
});
