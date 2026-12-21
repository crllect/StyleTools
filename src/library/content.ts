import { splitPage } from "../shared/capture/pageFiles";
import type { ReadDataUrl, Split, StoredFile } from "../shared/capture/storedCapture";
import { joinCapture, joinRecording, joinScreen, splitCapture, splitRecording, splitScreen } from "../shared/capture/storedCapture";
import type { EntryContent, LibraryEntry, NewContent, NewEntry, StoredContent } from "./model";
import { hostOf, kindOf, thumbnailOf } from "./model";

export const contentFile = "entry.json";
export const snapshotFile = "snapshot.html";

export const splitContent = ( content: NewContent ): Split<StoredContent> => {
	const component = content.component ? splitCapture( content.component ) : null;
	const screen = content.screen ? splitScreen( content.screen ) : null;
	const recording = content.recording ? splitRecording( content.recording ) : null;
	const page = content.page ? splitPage( content.page ) : null;
	return {
		stored: {
			html: content.html,
			css: content.css,
			tokens: content.tokens,
			component: component?.stored ?? null,
			screen: screen?.stored ?? null,
			recording: recording?.stored ?? null,
			page: page?.stored ?? null
		},
		files: [
			...component?.files ?? [],
			...screen?.files ?? [],
			...recording?.files ?? [],
			...page?.files ?? []
		]
	};
};

export const joinContent = async (
	stored: StoredContent,
	read: ReadDataUrl
): Promise<EntryContent> => {
	const [ component, screen, recording ] = await Promise.all( [
		stored.component ? joinCapture( stored.component, read ) : null,
		stored.screen ? joinScreen( stored.screen, read ) : null,
		stored.recording ? joinRecording( stored.recording, read ) : null
	] );
	return {
		html: stored.html,
		css: stored.css,
		tokens: stored.tokens,
		component,
		screen,
		recording,
		page: stored.page
	};
};

const textFile = ( path: string, text: string, type: string ): StoredFile => ( {
	path,
	blob: new Blob( [ text ], { type } )
} );

export type EntryRecord = { entry: LibraryEntry; files: StoredFile[] };

export const entryRecordOf = (
	{ name, category, size, sourceUrl, sourceTitle, ...content }: NewEntry,
	snapshotHtml: string | null,
	{ id, savedAt }: Pick<LibraryEntry, "id" | "savedAt">
): EntryRecord => {
	const { stored, files: binaries } = splitContent( content );
	const files = [
		textFile( contentFile, JSON.stringify( stored ), "application/json" ),
		...( snapshotHtml === null ? [] : [ textFile( snapshotFile, snapshotHtml, "text/html" ) ] ),
		...binaries
	];
	return {
		entry: {
			id,
			name,
			category,
			size,
			sourceUrl,
			sourceTitle,
			host: hostOf( sourceUrl ),
			kind: kindOf( stored ),
			savedAt,
			bytes: files.reduce( ( total, { blob } ) => total + blob.size, 0 ),
			thumbnail: thumbnailOf( stored ),
			hasHtml: content.html !== "",
			hasCss: content.css !== "",
			hasSnapshot: snapshotHtml !== null
		},
		files
	};
};
