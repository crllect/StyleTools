import type { ComponentCapture } from "../shared/capture/components";
import type { NewPage, StoredPage } from "../shared/capture/pageCapture";
import type { ScreenCapture } from "../shared/capture/screens";
import type { FileRef, StoredCapture, StoredRecording, StoredScreen } from "../shared/capture/storedCapture";
import type { NewRecording, RecordingSummary } from "../shared/motion/recording";
import type { Token } from "../shared/tokens/tokens";

export const categories = [
	"Button",
	"Link",
	"Card",
	"Navigation",
	"Hero",
	"Section",
	"Form",
	"Logo",
	"Icon",
	"Image",
	"Animation",
	"Typography",
	"Palette",
	"Styles",
	"Page",
	"Screen",
	"Recording",
	"Tokens",
	"Other"
] as const;

export type Category = typeof categories[number];

export const entryKinds = [
	"component",
	"page",
	"screen",
	"recording",
	"tokens",
	"markup"
] as const;

export type EntryKind = typeof entryKinds[number];

export type Size = { width: number; height: number };

export type EntryContent = {
	html: string;
	css: string;
	component: ComponentCapture | null;
	screen: ScreenCapture | null;
	tokens: Token[] | null;
	recording: RecordingSummary | null;
	page: StoredPage | null;
};

export type NewContent = Omit<EntryContent, "recording" | "page"> & {
	recording: NewRecording | null;
	page: NewPage | null;
};

export type StoredContent = Omit<EntryContent, "component" | "screen" | "recording"> & {
	component: StoredCapture | null;
	screen: StoredScreen | null;
	recording: StoredRecording | null;
};

export type EntryDetails = {
	name: string;
	category: Category;
	size: Size;
	sourceUrl: string;
	sourceTitle: string;
};

export type NewEntry = EntryDetails & NewContent;

export type LibraryEntry = EntryDetails & {
	id: string;
	host: string;
	kind: EntryKind;
	savedAt: number;
	bytes: number;
	thumbnail: FileRef | null;
	hasHtml: boolean;
	hasCss: boolean;
	hasSnapshot: boolean;
};

export type LoadedEntry = { entry: LibraryEntry; content: EntryContent };

export const isCategory = ( value: unknown ): value is Category =>
	categories.some( ( category ) => category === value );

const localHost = "local";
const folderSafeHost = /^[\w.:[\]-]+$/;

export const hostOf = ( url: string ) => {
	const hostname = URL.canParse( url ) ? new URL( url ).hostname : "";
	return folderSafeHost.test( hostname ) && !/^\.+$/.test( hostname ) ? hostname : localHost;
};

const urlTitle = /^[a-z][a-z\d+.-]*:\/\//i;

export const displayTitleOf = ( title: string ) => {
	const clean = title.trim();
	return clean !== "" && !urlTitle.test( clean ) ? clean : "";
};

export const displayEntryName = ( name: string ) => {
	const split = name.indexOf( " - " );
	if ( split < 0 ) return name;
	const title = name.slice( split + 3 );
	if ( !urlTitle.test( title ) ) return name;
	const host = URL.canParse( title ) ? new URL( title ).hostname : "";
	return host === "" ? name.slice( 0, split ) : `${name.slice( 0, split + 3 )}${host}`;
};

export const kindOf = (
	{ component, page, screen, recording, tokens }: Pick<
		EntryContent | StoredContent,
		"component" | "page" | "screen" | "recording" | "tokens"
	>
): EntryKind => {
	if ( component ) return "component";
	if ( page ) return "page";
	if ( screen ) return "screen";
	if ( recording ) return "recording";
	if ( tokens ) return "tokens";
	return "markup";
};

export const thumbnailOf = ( { component, page, screen, recording }: StoredContent ) =>
	component?.image ?? page?.thumbnail ?? screen?.image ?? recording?.still ?? null;

export const standaloneDocument = ( { html, css }: Pick<EntryContent, "html" | "css"> ) =>
	`<!doctype html>\n<meta charset="utf-8">\n<style>\n${css}\n</style>\n${html}\n`;
