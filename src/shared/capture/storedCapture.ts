import type { DecodedData } from "../dataUrl";
import { bytesOfDataUrl } from "../dataUrl";
import type { NewRecording, RecordingSummary } from "../motion/recording";
import { recordingFileName } from "../motion/recording";
import type { BackdropImage, CaptureAsset, ComponentCapture } from "./components";
import { assetPath } from "./components";
import type { ScreenCapture } from "./screens";

export type FileRef = { path: string; type: string; size: number };

export type StoredFile = { path: string; blob: Blob };

export type StoredAsset = Omit<CaptureAsset, "data">;

export type StoredBackdropImage = Omit<BackdropImage, "src"> & { file: FileRef };

export type StoredCapture = Omit<ComponentCapture, "image" | "backdropImage" | "assets"> & {
	image: FileRef | null;
	backdropImage: StoredBackdropImage | null;
	assets: StoredAsset[];
};

export type StoredScreen = Omit<ScreenCapture, "image"> & { image: FileRef | null };

export type StoredRecording = Omit<RecordingSummary, "still"> & { still: FileRef | null };

export type Split<Stored> = { stored: Stored; files: StoredFile[] };

export type ReadDataUrl = ( file: FileRef ) => Promise<string | null>;

type Stored<Value> = { value: Value; file: StoredFile };

const extensionsByType: Record<string, string> = {
	"image/png": "png",
	"image/jpeg": "jpg",
	"image/webp": "webp",
	"image/gif": "gif",
	"image/avif": "avif",
	"image/svg+xml": "svg"
};

const safeFileName = /^[a-z\d][\w-]*(?:\.[\w-]+)*$/i;
const maxFileNameLength = 160;

export const isSafeFileName = ( name: string ) =>
	name.length <= maxFileNameLength && safeFileName.test( name );

const storedOf = ( path: string, { type, bytes }: DecodedData ): Stored<FileRef> => ( {
	value: { path, type, size: bytes.length },
	file: { path, blob: new Blob( [ bytes ], { type } ) }
} );

const imageOf = ( stem: string, dataUrl: string ) => {
	const decoded = bytesOfDataUrl( dataUrl );
	return decoded
		? storedOf( `${stem}.${extensionsByType[decoded.type] ?? "bin"}`, decoded )
		: null;
};

const backdropOf = ( backdropImage: BackdropImage ): Stored<StoredBackdropImage> | null => {
	const { src, ...box } = backdropImage;
	const image = imageOf( "backdrop", src );
	return image ? { value: { ...box, file: image.value }, file: image.file } : null;
};

const assetOf = ( { data, ...asset }: CaptureAsset ): Stored<StoredAsset> | null => {
	const decoded = isSafeFileName( asset.name ) ? bytesOfDataUrl( data ) : null;
	if ( !decoded ) return null;
	const { value, file } = storedOf( assetPath( asset.name ), decoded );
	return { value: { ...asset, type: value.type, size: value.size }, file };
};

const isPresent = <Value>( value: Value | null ): value is Value => value !== null;

export const splitCapture = ( capture: ComponentCapture ): Split<StoredCapture> => {
	const { image, backdropImage, assets = [], ...rest } = capture;
	const storedImage = image ? imageOf( "image", image ) : null;
	const storedBackdrop = backdropImage ? backdropOf( backdropImage ) : null;
	const storedAssets = assets.map( assetOf ).filter( isPresent );
	return {
		stored: {
			...rest,
			image: storedImage?.value ?? null,
			backdropImage: storedBackdrop?.value ?? null,
			assets: storedAssets.map( ( { value } ) => value )
		},
		files: [ storedImage, storedBackdrop, ...storedAssets ]
			.filter( isPresent )
			.map( ( { file } ) => file )
	};
};

const assetRefOf = ( { name, type, size }: StoredAsset ): FileRef => ( {
	path: assetPath( name ),
	type,
	size
} );

const joinedAssetOf = async ( asset: StoredAsset, read: ReadDataUrl ) => {
	const data = await read( assetRefOf( asset ) );
	return data ? { ...asset, data } : null;
};

const joinedBackdropOf = async ( { file, ...box }: StoredBackdropImage, read: ReadDataUrl ) => {
	const src = await read( file );
	return src ? { ...box, src } : null;
};

export const joinCapture = async (
	stored: StoredCapture,
	read: ReadDataUrl
): Promise<ComponentCapture> => {
	const { image, backdropImage, assets, ...rest } = stored;
	const [ imageUrl, joinedBackdrop, joinedAssets ] = await Promise.all( [
		image ? read( image ) : null,
		backdropImage ? joinedBackdropOf( backdropImage, read ) : null,
		Promise.all( assets.map( ( asset ) => joinedAssetOf( asset, read ) ) )
	] );
	return {
		...rest,
		...( imageUrl ? { image: imageUrl } : {} ),
		...( joinedBackdrop ? { backdropImage: joinedBackdrop } : {} ),
		assets: joinedAssets.filter( isPresent )
	};
};

export const splitScreen = ( screen: ScreenCapture ): Split<StoredScreen> => {
	const { image, ...rest } = screen;
	const stored = imageOf( "screen", image );
	return {
		stored: { ...rest, image: stored?.value ?? null },
		files: stored ? [ stored.file ] : []
	};
};

export const joinScreen = async (
	stored: StoredScreen,
	read: ReadDataUrl
): Promise<ScreenCapture> => {
	const { image, ...rest } = stored;
	return { ...rest, image: ( image ? await read( image ) : null ) ?? "" };
};

export const splitRecording = (
	{ data, still, ...facts }: NewRecording
): Split<StoredRecording> => {
	const image = still ? imageOf( "still", still ) : null;
	return {
		stored: { ...facts, still: image?.value ?? null },
		files: [
			...( image ? [ image.file ] : [] ),
			{ path: recordingFileName, blob: new Blob( [ data ], { type: "application/json" } ) }
		]
	};
};

export const joinRecording = async (
	{ still, ...facts }: StoredRecording,
	read: ReadDataUrl
): Promise<RecordingSummary> => ( { ...facts, still: still ? await read( still ) : null } );
