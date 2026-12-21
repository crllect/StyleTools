import { createPrivateKey, generateKeyPairSync } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ZipEntry } from "../src/shared/zip.ts";
import { crxOf } from "./package/crx.ts";
import { zipOf } from "./package/zip.ts";

const root = resolve( dirname( fileURLToPath( import.meta.url ) ), ".." );
const distDirectory = join( root, "dist" );
const outputDirectory = join( root, "artifacts/StyleTools" );
const keyFile = join( outputDirectory, "StyleTools.pem" );
const keyBits = 2048;

const build = async () => {
	const child = Bun.spawn( [ "bun", join( root, "scripts/build.ts" ) ], {
		stdout: "inherit",
		stderr: "inherit"
	} );
	if ( await child.exited !== 0 ) throw new Error( "The production build failed" );
};

const filesUnder = async ( directory: string ): Promise<ZipEntry[]> => {
	const entries = await readdir( directory, { recursive: true, withFileTypes: true } );
	return Promise.all(
		entries
			.filter( ( entry ) => entry.isFile() && entry.name !== ".DS_Store" )
			.map( async ( entry ) => {
				const path = join( entry.parentPath, entry.name );
				return {
					name: relative( directory, path ),
					data: new Uint8Array( await readFile( path ) )
				};
			} )
	);
};

const signingKey = async () => {
	const existing = Bun.file( keyFile );
	if ( await existing.exists() ) return createPrivateKey( await existing.text() );
	const { privateKey } = generateKeyPairSync( "rsa", { modulusLength: keyBits } );
	await writeFile( keyFile, privateKey.export( { type: "pkcs8", format: "pem" } ), {
		mode: 0o600
	} );
	console.log(
		`Created a signing key at ${relative( root, keyFile )}; keep it to keep the extension ID`
	);
	return privateKey;
};

await build();
await mkdir( outputDirectory, { recursive: true } );
const { version } = await Bun.file( join( distDirectory, "manifest.json" ) ).json();
const zip = zipOf( await filesUnder( distDirectory ) );
const crx = crxOf( zip, await signingKey() );
const baseName = `StyleTools-${version}`;
await writeFile( join( outputDirectory, `${baseName}.zip` ), zip );
await writeFile( join( outputDirectory, `${baseName}.crx` ), crx.bytes );
console.log(
	`Packaged ${baseName} (extension ID ${crx.id}) in ${relative( root, outputDirectory )}`
);
