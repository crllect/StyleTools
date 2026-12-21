import type { KeyObject } from "node:crypto";
import { createHash, createPublicKey, createSign } from "node:crypto";

const crxVersion = 3;
const signatureContext = "CRX3 SignedData\0";
const idLength = 16;
const idAlphabet = "abcdefghijklmnop";

const varint = ( value: number ) => {
	const bytes: number[] = [];
	let rest = value;
	while ( rest > 0x7f ) {
		bytes.push( ( rest & 0x7f ) | 0x80 );
		rest >>>= 7;
	}
	bytes.push( rest );
	return Buffer.from( bytes );
};

const field = ( number: number, value: Uint8Array ) =>
	Buffer.concat( [ varint( ( number << 3 ) | 2 ), varint( value.length ), value ] );

const uint32 = ( value: number ) => {
	const bytes = Buffer.alloc( 4 );
	bytes.writeUInt32LE( value );
	return bytes;
};

export const extensionIdOf = ( publicKey: Uint8Array ) =>
	[ ...createHash( "sha256" ).update( publicKey ).digest().subarray( 0, idLength ) ]
		.flatMap( ( byte ) => [ idAlphabet[byte >> 4], idAlphabet[byte & 0xf] ] )
		.join( "" );

export const crxOf = ( zip: Uint8Array, privateKey: KeyObject ) => {
	const publicKey = createPublicKey( privateKey ).export( { type: "spki", format: "der" } );
	const crxId = createHash( "sha256" ).update( publicKey ).digest().subarray( 0, idLength );
	const signedData = field( 1, crxId );
	const signature = createSign( "sha256" )
		.update( signatureContext )
		.update( uint32( signedData.length ) )
		.update( signedData )
		.update( zip )
		.sign( privateKey );
	const proof = Buffer.concat( [ field( 1, publicKey ), field( 2, signature ) ] );
	const header = Buffer.concat( [ field( 2, proof ), field( 10000, signedData ) ] );
	return {
		bytes: Buffer.concat( [
			Buffer.from( "Cr24" ),
			uint32( crxVersion ),
			uint32( header.length ),
			header,
			zip
		] ),
		id: extensionIdOf( publicKey )
	};
};
