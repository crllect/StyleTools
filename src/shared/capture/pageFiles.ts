import { bytesOfDataUrl } from "../dataUrl";
import type { NewPage, StoredPage } from "./pageCapture";
import { elementsFile, profileFile } from "./pageCapture";
import type { FileRef, Split, StoredFile } from "./storedCapture";

type Stored = { ref: FileRef; file: StoredFile };

const extensionsByType: Record<string, string> = {
	"image/png": "png",
	"image/jpeg": "jpg",
	"image/webp": "webp"
};

const storedFileOf = ( path: string, blob: Blob ): Stored => ( {
	ref: { path, type: blob.type, size: blob.size },
	file: { path, blob }
} );

const imageFileOf = ( stem: string, dataUrl: string | null ) => {
	const decoded = dataUrl ? bytesOfDataUrl( dataUrl ) : null;
	if ( !decoded ) return null;
	const extension = extensionsByType[decoded.type] ?? "bin";
	return storedFileOf(
		`${stem}.${extension}`,
		new Blob( [ decoded.bytes ], { type: decoded.type } )
	);
};

const jsonFileOf = ( path: string, value: unknown ) =>
	storedFileOf( path, new Blob( [ JSON.stringify( value ) ], { type: "application/json" } ) );

export const splitPage = (
	{ screenshot, thumbnail, elements, profile, assetFiles, ...facts }: NewPage
): Split<StoredPage> => {
	const screenshotFile = imageFileOf( "page-screenshot", screenshot );
	const thumbnailFile = imageFileOf( "page-thumbnail", thumbnail );
	const elementsStored = jsonFileOf( elementsFile, elements );
	const profileStored = profile ? jsonFileOf( profileFile, profile ) : null;
	return {
		stored: {
			...facts,
			screenshot: screenshotFile?.ref ?? null,
			thumbnail: thumbnailFile?.ref ?? null,
			elements: elementsStored.ref,
			profile: profileStored?.ref ?? null
		},
		files: [
			...[ screenshotFile, thumbnailFile, elementsStored, profileStored ].flatMap( (
				stored
			) => stored ? [ stored.file ] : [] ),
			...assetFiles
		]
	};
};
