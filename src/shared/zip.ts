export type ZipEntry = { name: string; data: Uint8Array };

export type PackedEntry = ZipEntry & { crc: number; method: number; body: Uint8Array };

export const deflated = 8;
export const stored = 0;

const utf8Flag = 0x0800;
const zipVersion = 20;
const localSignature = 0x04034b50;
const centralSignature = 0x02014b50;
const endSignature = 0x06054b50;
const crcPolynomial = 0xedb88320;
const dosEpochYear = 1980;

const crcTable = Uint32Array.from( { length: 256 }, ( _, index ) => {
	let value = index;
	for ( let bit = 0; bit < 8; bit++ ) {
		value = value & 1 ? crcPolynomial ^ ( value >>> 1 ) : value >>> 1;
	}
	return value >>> 0;
} );

export const crc32Of = ( bytes: Uint8Array ) => {
	let crc = 0xffffffff;
	for ( const byte of bytes ) crc = ( crcTable[( crc ^ byte ) & 0xff] ?? 0 ) ^ ( crc >>> 8 );
	return ( crc ^ 0xffffffff ) >>> 0;
};

export const dosTimeOf = ( date: Date ) => ( {
	time: ( date.getHours() << 11 ) | ( date.getMinutes() << 5 ) | ( date.getSeconds() >> 1 ),
	day: ( ( Math.max( date.getFullYear(), dosEpochYear ) - dosEpochYear ) << 9 )
		| ( ( date.getMonth() + 1 ) << 5 )
		| date.getDate()
} );

const bytesOf = ( size: number, write: ( view: DataView ) => void ) => {
	const bytes = new Uint8Array( size );
	write( new DataView( bytes.buffer ) );
	return bytes;
};

const concat = ( parts: Uint8Array[] ) => {
	const result = new Uint8Array( parts.reduce( ( total, part ) => total + part.length, 0 ) );
	let offset = 0;
	for ( const part of parts ) {
		result.set( part, offset );
		offset += part.length;
	}
	return result;
};

export const archiveOf = ( entries: PackedEntry[], modified: Date ) => {
	const { time, day } = dosTimeOf( modified );
	const locals: Uint8Array[] = [];
	const centrals: Uint8Array[] = [];
	let offset = 0;
	for ( const entry of entries ) {
		const name = new TextEncoder().encode( entry.name );
		const local = bytesOf( 30, ( view ) => {
			view.setUint32( 0, localSignature, true );
			view.setUint16( 4, zipVersion, true );
			view.setUint16( 6, utf8Flag, true );
			view.setUint16( 8, entry.method, true );
			view.setUint16( 10, time, true );
			view.setUint16( 12, day, true );
			view.setUint32( 14, entry.crc, true );
			view.setUint32( 18, entry.body.length, true );
			view.setUint32( 22, entry.data.length, true );
			view.setUint16( 26, name.length, true );
		} );
		const central = bytesOf( 46, ( view ) => {
			view.setUint32( 0, centralSignature, true );
			view.setUint16( 4, zipVersion, true );
			view.setUint16( 6, zipVersion, true );
			view.setUint16( 8, utf8Flag, true );
			view.setUint16( 10, entry.method, true );
			view.setUint16( 12, time, true );
			view.setUint16( 14, day, true );
			view.setUint32( 16, entry.crc, true );
			view.setUint32( 20, entry.body.length, true );
			view.setUint32( 24, entry.data.length, true );
			view.setUint16( 28, name.length, true );
			view.setUint32( 42, offset, true );
		} );
		locals.push( local, name, entry.body );
		centrals.push( central, name );
		offset += local.length + name.length + entry.body.length;
	}
	const directory = concat( centrals );
	const end = bytesOf( 22, ( view ) => {
		view.setUint32( 0, endSignature, true );
		view.setUint16( 8, entries.length, true );
		view.setUint16( 10, entries.length, true );
		view.setUint32( 12, directory.length, true );
		view.setUint32( 16, offset, true );
	} );
	return concat( [ ...locals, directory, end ] );
};

export const smallerOf = ( data: Uint8Array, packed: Uint8Array ) =>
	packed.length < data.length
		? { method: deflated, body: packed }
		: { method: stored, body: data };

const deflate = async ( data: Uint8Array ) =>
	new Uint8Array(
		await new Response(
			new Blob( [ data as Uint8Array<ArrayBuffer> ] ).stream().pipeThrough(
				new CompressionStream( "deflate-raw" )
			)
		)
			.arrayBuffer()
	);

const packedOf = async ( entry: ZipEntry ): Promise<PackedEntry> => ( {
	...entry,
	crc: crc32Of( entry.data ),
	...smallerOf( entry.data, await deflate( entry.data ) )
} );

export const zipOf = async ( entries: ZipEntry[], modified = new Date() ) =>
	archiveOf( await Promise.all( entries.map( packedOf ) ), modified );

export const textEntryOf = ( name: string, text: string ): ZipEntry => ( {
	name,
	data: new TextEncoder().encode( text )
} );

export const uniqueNamer = ( separator = "-" ) => {
	const taken = new Set<string>();
	return ( stem: string ) => {
		let name = stem;
		for ( let count = 2; taken.has( name ); count++ ) name = `${stem}${separator}${count}`;
		taken.add( name );
		return name;
	};
};
