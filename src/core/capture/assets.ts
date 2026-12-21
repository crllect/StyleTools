import type { CaptureAsset, CaptureVersion, ComponentCapture, FetchedAsset } from "../../shared/capture/components";
import { assetPath, variantDeclarationsOf } from "../../shared/capture/components";
import { sendRequest } from "../../shared/protocol";

const maxEmbeddedLength = 2_500_000;
const cssUrl = /url\(\s*(["']?)(https?:\/\/[^"')\s]+)\1\s*\)/g;
const htmlUrl = /\s(?:src|poster)="(https?:\/\/[^"]+)"/g;
const svgImageUrl = /<image\b[^>]*?\s(?:href|xlink:href)="(https?:\/\/[^"]+)"/g;
const srcsetValue = /\ssrcset="([^"]+)"/g;
const fontFaceBlock = /@font-face\s*\{[^}]*\}/g;
const fontExtension = /^(woff2?|ttf|otf|eot)$/;
const hashLike = /^(?=.*\d)[a-z\d~]{6,}$/i;

const unescapeHtml = ( text: string ) => text.replaceAll( "&amp;", "&" );

const slug = ( text: string ) =>
	text.toLowerCase().replace( /[^a-z\d]+/g, "-" ).replace( /^-|-$/g, "" );

const matchesOf = ( text: string, pattern: RegExp, group: number ) =>
	[ ...text.matchAll( pattern ) ].flatMap( ( match ) => match[group] ? [ match[group] ] : [] );

const fileOf = ( url: string ) => {
	const last = decodeURIComponent( new URL( url ).pathname.split( "/" ).pop() ?? "" );
	const dot = last.lastIndexOf( "." );
	return dot > 0
		? {
			stem: last.slice( 0, dot ),
			extension: last.slice( dot + 1 ).toLowerCase().replace( /[^a-z\d]/g, "" )
		}
		: { stem: last, extension: "" };
};

const imageStemOf = ( url: string ) =>
	slug(
		fileOf( url )
			.stem
			.split( /[-_.]/ )
			.filter( ( part ) => !hashLike.test( part ) )
			.join( "-" )
	) || "image";

const declaredIn = ( block: string, descriptor: string ) =>
	new RegExp( `${descriptor}:\\s*([^;]+);` ).exec( block )?.[1]?.trim() ?? "";

const fontStemsIn = ( rootCss: string ) => {
	const stems = new Map<string, string>();
	for ( const block of rootCss.match( fontFaceBlock ) ?? [] ) {
		const stem = [
			slug( declaredIn( block, "font-family" ).replace( /["']/g, "" ) ) || "font",
			slug( declaredIn( block, "font-weight" ) ) || "400",
			slug( declaredIn( block, "font-style" ) ) || "normal"
		]
			.join( "-" );
		matchesOf( block, cssUrl, 2 ).forEach( ( url ) => stems.set( url, stem ) );
	}
	return stems;
};

const textsOf = ( capture: ComponentCapture ) => [
	capture.rootCss,
	...capture.rules.flatMap( ( rule ) => rule.declarations ),
	...capture.variants.flatMap( variantDeclarationsOf )
];

export const assetUrlsOf = ( capture: ComponentCapture ) => {
	const fromCss = textsOf( capture ).flatMap( ( text ) => matchesOf( text, cssUrl, 2 ) );
	const fromHtml = [
		...matchesOf( capture.html, htmlUrl, 1 ),
		...matchesOf( capture.html, svgImageUrl, 1 ),
		...matchesOf( capture.html, srcsetValue, 1 ).flatMap( ( srcset ) =>
			srcset.split( "," ).flatMap( ( candidate ) => candidate.trim().split( /\s+/ )[0] ?? [] )
		)
	]
		.map( unescapeHtml );
	return [ ...new Set( [ ...fromCss, ...fromHtml ] ) ].filter( ( url ) =>
		/^https?:\/\//.test( url )
	);
};

const uniqueName = ( stem: string, extension: string, taken: Set<string> ) => {
	let name = extension ? `${stem}.${extension}` : stem;
	for ( let count = 2; taken.has( name ); count++ ) {
		name = extension ? `${stem}-${count}.${extension}` : `${stem}-${count}`;
	}
	taken.add( name );
	return name;
};

const assetsFrom = ( capture: ComponentCapture, fetched: FetchedAsset[] ) => {
	const fontStems = fontStemsIn( capture.rootCss );
	const own = capture.assets ?? [];
	const taken = new Set( own.map( ( { name } ) => name ) );
	let embedded = own.reduce( ( total, { data } ) => total + data.length, 0 );
	return fetched.flatMap( ( asset ): CaptureAsset[] => {
		embedded += asset.data.length;
		if ( embedded > maxEmbeddedLength ) return [];
		const { extension } = fileOf( asset.url );
		const isFont = fontStems.has( asset.url ) || fontExtension.test( extension );
		const stem = fontStems.get( asset.url ) ?? imageStemOf( asset.url );
		return [ {
			name: uniqueName( stem, extension, taken ),
			kind: isFont ? "font" : "image",
			type: asset.type,
			size: asset.size,
			source: asset.url,
			data: asset.data
		} ];
	} );
};

export const withAssets = (
	capture: ComponentCapture,
	fetched: FetchedAsset[]
): ComponentCapture => {
	const assets = assetsFrom( capture, fetched );
	if ( assets.length === 0 ) return capture;
	const replacements = assets
		.flatMap( ( { source, name } ) => [
			[ source, assetPath( name ) ],
			[ source.replaceAll( "&", "&amp;" ), assetPath( name ) ]
		] )
		.sort( ( [ a = "" ], [ b = "" ] ) => b.length - a.length );
	const rewrite = ( text: string ) =>
		replacements.reduce(
			( result, [ from = "", to = "" ] ) => result.replaceAll( from, to ),
			text
		);
	const rewritten = <Version extends CaptureVersion>( version: Version ): Version => ( {
		...version,
		rootCss: rewrite( version.rootCss ),
		rootVariables: version.rootVariables.map( rewrite ),
		scopedCss: version.scopedCss.map( rewrite ),
		html: rewrite( version.html ),
		code: {
			css: rewrite( version.code.css ),
			html: rewrite( version.code.html ),
			react: rewrite( version.code.react ),
			tailwind: rewrite( version.code.tailwind ),
			tailwindReact: rewrite( version.code.tailwindReact ),
			theme: rewrite( version.code.theme ),
			js: rewrite( version.code.js )
		},
		rules: version.rules.map( ( rule ) => ( {
			...rule,
			declarations: rule.declarations.map( rewrite )
		} ) ),
		variants: version.variants.map( ( variant ) => ( {
			...variant,
			declarations: variant.declarations.map( rewrite ),
			parts: variant.parts.map( ( part ) => ( {
				...part,
				declarations: part.declarations.map( rewrite )
			} ) )
		} ) )
	} );
	return {
		...rewritten( capture ),
		unoptimized: capture.unoptimized ? rewritten( capture.unoptimized ) : undefined,
		assets: [ ...capture.assets ?? [], ...assets ]
	};
};

export const embedAssets = async ( capture: ComponentCapture ) => {
	const urls = assetUrlsOf( capture );
	if ( urls.length === 0 ) return capture;
	const fetched = await sendRequest( { type: "fetchAssets", urls } ) ?? [];
	return withAssets( capture, fetched );
};
