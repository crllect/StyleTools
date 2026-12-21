import { describe, expect, test } from "bun:test";
import { inflateRawSync } from "node:zlib";
import { crc32Of, deflated, dosTimeOf, stored, textEntryOf, uniqueNamer, zipOf } from "../../src/shared/zip";

type ReadEntry = { name: string; method: number; crc: number; data: Uint8Array; modified: number };

const endSignature = 0x06054b50;
const centralSignature = 0x02014b50;
const localSignature = 0x04034b50;

const entriesOf = ( archive: Uint8Array ): ReadEntry[] => {
	const view = new DataView( archive.buffer, archive.byteOffset, archive.byteLength );
	const end = archive.length - 22;
	expect( view.getUint32( end, true ) ).toBe( endSignature );
	const count = view.getUint16( end + 10, true );
	let cursor = view.getUint32( end + 16, true );
	const entries: ReadEntry[] = [];
	for ( let index = 0; index < count; index++ ) {
		expect( view.getUint32( cursor, true ) ).toBe( centralSignature );
		const method = view.getUint16( cursor + 10, true );
		const modified = view.getUint32( cursor + 12, true );
		const crc = view.getUint32( cursor + 16, true );
		const packedSize = view.getUint32( cursor + 20, true );
		const size = view.getUint32( cursor + 24, true );
		const nameLength = view.getUint16( cursor + 28, true );
		const offset = view.getUint32( cursor + 42, true );
		const name = new TextDecoder().decode(
			archive.subarray( cursor + 46, cursor + 46 + nameLength )
		);
		expect( view.getUint32( offset, true ) ).toBe( localSignature );
		expect( view.getUint32( offset + 14, true ) ).toBe( crc );
		const bodyStart = offset
			+ 30
			+ view.getUint16( offset + 26, true )
			+ view.getUint16( offset + 28, true );
		const body = archive.subarray( bodyStart, bodyStart + packedSize );
		const data = method === deflated ? new Uint8Array( inflateRawSync( body ) ) : body;
		expect( data.length ).toBe( size );
		entries.push( { name, method, crc, data, modified } );
		cursor += 46 + nameLength;
	}
	return entries;
};

describe("zip", () => {
	test("crc32 matches Bun's", () => {
		for ( const text of [ "", "a", "hello world", "x".repeat( 5000 ) ] ) {
			const bytes = new TextEncoder().encode( text );
			expect( crc32Of( bytes ) ).toBe( Bun.hash.crc32( bytes ) );
		}
	});

	test("round trips text and binary entries", async () => {
		const binary = Uint8Array.from( { length: 300 }, ( _, index ) => ( index * 37 ) % 256 );
		const archive = await zipOf( [
			textEntryOf( "button/button.css", ".button {\n\tcolor: red;\n}\n".repeat( 20 ) ),
			textEntryOf( "naïve/ü.txt", "a" ),
			{ name: "button/assets/logo.png", data: binary }
		] );
		const entries = entriesOf( archive );
		expect( entries.map( ( { name } ) => name ) ).toEqual( [
			"button/button.css",
			"naïve/ü.txt",
			"button/assets/logo.png"
		] );
		const [ css, tiny, image ] = entries;
		expect( css?.method ).toBe( deflated );
		expect( new TextDecoder().decode( css?.data ) ).toBe(
			".button {\n\tcolor: red;\n}\n".repeat( 20 )
		);
		expect( tiny?.method ).toBe( stored );
		expect( image?.data ).toEqual( binary );
		for ( const entry of entries ) expect( entry.crc ).toBe( Bun.hash.crc32( entry.data ) );
	});

	test("writes the date in DOS format", async () => {
		const date = new Date( 2026, 11, 18, 14, 30, 42 );
		const { time, day } = dosTimeOf( date );
		expect( day >> 9 ).toBe( 46 );
		expect( ( day >> 5 ) & 0xf ).toBe( 12 );
		expect( day & 0x1f ).toBe( 18 );
		expect( time >> 11 ).toBe( 14 );
		expect( ( time >> 5 ) & 0x3f ).toBe( 30 );
		expect( ( time & 0x1f ) * 2 ).toBe( 42 );
		const [ entry ] = entriesOf( await zipOf( [ textEntryOf( "a.txt", "a" ) ], date ) );
		expect( entry?.modified ).toBe( ( ( day << 16 ) | time ) >>> 0 );
	});

	test("an empty archive is only the end record", async () => {
		const archive = await zipOf( [] );
		expect( archive.length ).toBe( 22 );
		expect( entriesOf( archive ) ).toEqual( [] );
	});

	test("unique names count up from 2", () => {
		const dashed = uniqueNamer();
		expect( [ "card", "card", "card", "button" ].map( dashed ) ).toEqual( [
			"card",
			"card-2",
			"card-3",
			"button"
		] );
		const joined = uniqueNamer( "" );
		expect( [ "logoUrl", "logoUrl" ].map( joined ) ).toEqual( [ "logoUrl", "logoUrl2" ] );
	});
});
