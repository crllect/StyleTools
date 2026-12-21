import { deflateRawSync } from "node:zlib";
import type { ZipEntry } from "../../src/shared/zip.ts";
import { archiveOf, smallerOf } from "../../src/shared/zip.ts";

const fixedDate = new Date( 1980, 0, 1 );

export const zipOf = ( entries: ZipEntry[] ) =>
	archiveOf(
		[ ...entries ]
			.sort( ( a, b ) => a.name.localeCompare( b.name ) )
			.map( ( entry ) => ( {
				...entry,
				crc: Bun.hash.crc32( entry.data ),
				...smallerOf(
					entry.data,
					new Uint8Array( deflateRawSync( entry.data, { level: 9 } ) )
				)
			} ) ),
		fixedDate
	);
