import type { LibraryEntry, LoadedEntry } from "../library/model";
import type { CaptureAsset, ComponentCapture } from "../shared/capture/components";
import { assetPath, captureVersionOf } from "../shared/capture/components";
import { bytesOfDataUrl } from "../shared/dataUrl";
import { exportTokens } from "../shared/tokens/tokenExport";
import type { ZipEntry } from "../shared/zip";
import { textEntryOf, uniqueNamer } from "../shared/zip";
import { slugOf } from "./fileNames";

const exportedName = /export const (\w+)/;
const jsxString = /(=|:\s)"((?:[^"\\]|\\.)*)"/g;

const escapePattern = ( text: string ) => text.replace( /[.*+?^${}()|[\]\\]/g, "\\$&" );

const camelOf = ( text: string ) =>
	text
		.toLowerCase()
		.split( /[^a-z\d]+/ )
		.filter( Boolean )
		.map( ( word, index ) =>
			index === 0 ? word : `${word[0]?.toUpperCase()}${word.slice( 1 )}`
		)
		.join( "" );

const importNameOf = ( asset: CaptureAsset ) => {
	const stem = camelOf( asset.name.replace( /\.[^.]+$/, "" ) );
	return `${/^[a-z]/.test( stem ) ? stem : `asset${stem}`}Url`;
};

const templateTextOf = ( text: string ) =>
	text.replaceAll( "\\", "\\\\" ).replaceAll( "`", "\\`" ).replaceAll( "${", "\\${" );

const stringOf = ( literal: string ) => {
	try {
		return String( JSON.parse( `"${literal}"` ) );
	} catch {
		return "";
	}
};

export const withAssetImports = ( react: string, assets: CaptureAsset[] ) => {
	if ( assets.length === 0 ) return { imports: [], react };
	const nameOf = uniqueNamer( "" );
	const identifiers = new Map(
		assets.map( ( asset ) => [ assetPath( asset.name ), nameOf( importNameOf( asset ) ) ] )
	);
	const paths = new RegExp(
		`(${
			[ ...identifiers.keys() ]
				.sort( ( a, b ) => b.length - a.length )
				.map( escapePattern )
				.join( "|" )
		})`
	);
	const used = new Set<string>();
	const rewritten = react.replace( jsxString, ( match, prefix: string, literal: string ) => {
		const pieces = stringOf( literal ).split( paths );
		if ( pieces.length === 1 ) return match;
		const expression = pieces.length === 3 && pieces[0] === "" && pieces[2] === ""
			? identifiers.get( pieces[1] ?? "" ) ?? ""
			: `\`${
				pieces
					.map( ( piece, index ) =>
						index % 2 === 1
							? `\${${identifiers.get( piece )}}`
							: templateTextOf( piece )
					)
					.join( "" )
			}\``;
		pieces.forEach( ( piece, index ) => index % 2 === 1 && used.add( piece ) );
		return prefix === "=" ? `={${expression}}` : `${prefix}${expression}`;
	} );
	const imports = [ ...identifiers ]
		.filter( ( [ path ] ) => used.has( path ) )
		.map( ( [ path, name ] ) => `import ${name} from "./${path}";` );
	return { imports, react: rewritten };
};

const htmlDocumentOf = ( title: string, folder: string, capture: ComponentCapture ) =>
	[
		"<!doctype html>",
		"<html lang=\"en\">",
		"<meta charset=\"utf-8\">",
		`<title>${title.replaceAll( "&", "&amp;" ).replaceAll( "<", "&lt;" )}</title>`,
		`<link rel="stylesheet" href="${folder}.css">`,
		capture.code.html,
		...( capture.code.js ? [ `<script src="${folder}.js"></script>` ] : [] )
	]
		.join( "\n" ) + "\n";

type ComponentFiles = { files: ZipEntry[]; exported: { name: string; path: string } | null };

const componentFilesOf = (
	entry: LibraryEntry,
	capture: ComponentCapture,
	folder: string,
	exportNameOf: ( stem: string ) => string
): ComponentFiles => {
	const assets = capture.assets ?? [];
	const assetFiles = assets.flatMap( ( asset ) => {
		const decoded = bytesOfDataUrl( asset.data );
		return decoded
			? [ { name: `${folder}/${assetPath( asset.name )}`, data: decoded.bytes } ]
			: [];
	} );
	const files = [
		textEntryOf( `${folder}/${folder}.css`, `${capture.code.css}\n` ),
		textEntryOf( `${folder}/${folder}.html`, htmlDocumentOf( entry.name, folder, capture ) ),
		...( capture.code.js
			? [ textEntryOf( `${folder}/${folder}.js`, `${capture.code.js}\n` ) ]
			: [] ),
		...assetFiles
	];
	const declared = exportedName.exec( capture.code.react )?.[1];
	if ( !declared ) return { files, exported: null };
	const name = exportNameOf( declared );
	const { imports, react } = withAssetImports(
		capture.code.react.replace( exportedName, `export const ${name}` ),
		assets
	);
	const path = `${folder}/${name}.jsx`;
	return {
		files: [
			...files,
			textEntryOf(
				path,
				`${[ `import "./${folder}.css";`, ...imports ].join( "\n" )}\n\n${react}`
			)
		],
		exported: { name, path }
	};
};

export const bundleFilesOf = (
	entries: LoadedEntry[],
	{ optimized }: { optimized: boolean }
): ZipEntry[] => {
	const folderOf = uniqueNamer();
	const exportNameOf = uniqueNamer( "" );
	const components = entries.flatMap( ( { entry, content } ) =>
		content.component
			? [
				componentFilesOf(
					entry,
					captureVersionOf( content.component, optimized ),
					folderOf( slugOf( entry.name ) ),
					exportNameOf
				)
			]
			: []
	);
	const exports = components.flatMap( ( { exported } ) =>
		exported ? [ `export { ${exported.name} } from "./${exported.path}";` ] : []
	);
	const tokens = ( entries.find( ( { content } ) => content.tokens )?.content.tokens ?? [] )
		.filter(
			( token ) => token.hiddenBy === null
		);
	return [
		...components.flatMap( ( { files } ) => files ),
		...( exports.length > 0 ? [ textEntryOf( "index.js", `${exports.join( "\n" )}\n` ) ] : [] ),
		...( tokens.length > 0
			? [
				textEntryOf( "tokens.css", exportTokens( tokens, "css" ) ),
				textEntryOf( "tokens.json", exportTokens( tokens, "w3c" ) )
			]
			: [] )
	];
};
