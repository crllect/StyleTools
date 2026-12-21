import { isRecord } from "../persistenceProtocol";
import { isFiniteNumber, isShortText, isTextList } from "../validate";

export type SavedSample = { time: number; value: number | null; isRunning: boolean };

export type SavedScrollSample = { time: number; x: number; y: number };

export type SavedMarker = { time: number; kind: string };

export type SavedAttribute = [ name: string, value: string, namespace: string | null ];

export type SavedFieldState =
	| { kind: "checked"; on: boolean }
	| { kind: "selected"; on: boolean }
	| { kind: "value"; value: string };

export type SavedShadow = {
	id: number;
	children: SavedNode[];
	adopted: string[];
	pins: string;
};

export type SavedElement = {
	kind: "element";
	id: number;
	tag: string;
	namespace: string | null;
	attributes: SavedAttribute[];
	children: SavedNode[];
	content: SavedNode[] | null;
	shadow: SavedShadow | null;
	field: SavedFieldState | null;
};

export type SavedNode = SavedElement | { kind: "text"; id: number; text: string } | {
	kind: "comment";
	id: number;
	text: string;
};

export type SavedChange =
	| {
		kind: "attribute";
		time: number;
		target: number;
		name: string;
		namespace: string | null;
		before: string | null;
		after: string | null;
	}
	| { kind: "text"; time: number; target: number; before: string; after: string }
	| {
		kind: "children";
		time: number;
		target: number;
		added: number[];
		removed: number[];
		next: number | null;
	};

export type SavedCount = number | "infinite";

export type SavedTiming = {
	delay: number;
	endDelay: number;
	duration: SavedCount | string;
	iterations: SavedCount;
	iterationStart: number;
	direction: PlaybackDirection;
	easing: string;
	fill: FillMode;
};

export type SavedSpan = {
	from: number;
	to: number;
	target: number;
	pseudoElement: string | null;
	keyframes: Keyframe[];
	timing: SavedTiming;
};

export type SavedAnimation = { key: string; samples: SavedSample[]; spans: SavedSpan[] };

export type SavedTrack = { target: number; samples: SavedSample[] };

export type SavedScroll = { target: number; samples: SavedScrollSample[] };

export type SavedCanvas = { target: number; frames: { time: number; image: string }[] };

export type SavedImage = { target: number; time: number };

export type SavedAsset = { url: string; data: string };

export type SavedDocument = { id: number; root: SavedElement; adopted: string[]; pins: string };

export type SavedFrame = { target: number; offset: number; recording: SavedRecording };

export type SavedRecording = {
	duration: number;
	viewport: { width: number; height: number };
	quirks: boolean;
	document: SavedDocument;
	detached: SavedNode[];
	changes: SavedChange[];
	animations: SavedAnimation[];
	media: SavedTrack[];
	svgs: SavedTrack[];
	windowScroll: SavedScrollSample[];
	elementScroll: SavedScroll[];
	canvases: SavedCanvas[];
	images: SavedImage[];
	hover: { time: number; elements: number[] }[];
	focus: { time: number; element: number | null }[];
	values: { time: number; element: number; value: string }[];
	markers: SavedMarker[];
	assets: SavedAsset[];
	unreadableSheets: string[];
	frames: SavedFrame[];
};

export type FrameLink = { target: number; token: string };

export type RecordingSnapshot = {
	recording: SavedRecording;
	links: FrameLink[];
	assetUrls: string[];
};

export type FrameRecordingSnapshot = RecordingSnapshot & { offset: number };

export type FrameRecordingPart = { text: string; parts: number };

export type RecordingFacts = { duration: number; width: number; height: number; changes: number };

export type RecordingSummary = RecordingFacts & { still: string | null };

export type NewRecording = RecordingSummary & { data: string };

export type RecordingPart = { text: string; parts: number; facts: RecordingFacts };

export const recordingFileName = "recording.json";
export const replayPagePath = "pages/replay/replay.html";

export const replayHashOf = ( entryId: string ) => `entry/${encodeURIComponent( entryId )}`;

export const replayEntryIdOf = ( hash: string ) => {
	const [ kind, id = "" ] = hash.replace( /^#/, "" ).split( "/" );
	return kind === "entry" && id !== "" ? decodeURIComponent( id ) : null;
};

const changeCountOf = ( recording: SavedRecording ): number =>
	recording.frames.reduce(
		( sum, frame ) => sum + changeCountOf( frame.recording ),
		recording.changes.length
	);

export const factsOf = ( recording: SavedRecording ): RecordingFacts => ( {
	duration: recording.duration,
	width: recording.viewport.width,
	height: recording.viewport.height,
	changes: changeCountOf( recording )
} );

export const recordingPartLength = 8_000_000;

export const partsOf = ( text: string, length = recordingPartLength ) => {
	const parts: string[] = [];
	for ( let start = 0; start < text.length; start += length ) {
		parts.push( text.slice( start, start + length ) );
	}
	return parts.length > 0 ? parts : [ "" ];
};

type Produced<Meta> = { text: string; meta: Meta };

type ReadPart<Meta> = { text: string; parts: number; meta: Meta };

export const createPartReader = <Meta>(
	produce: () => Promise<Produced<Meta> | null>,
	length = recordingPartLength
) => {
	let pending: Promise<{ parts: string[]; meta: Meta } | null> | null = null;

	const read = async ( part: number ): Promise<ReadPart<Meta> | null> => {
		if ( part === 0 ) {
			pending = produce().then(
				( produced ) =>
					produced
						? { parts: partsOf( produced.text, length ), meta: produced.meta }
						: null,
				() => null
			);
		}
		const done = await pending;
		const text = done?.parts[part];
		if ( !done || text === undefined ) return null;
		if ( part === done.parts.length - 1 ) pending = null;
		return { text, parts: done.parts.length, meta: done.meta };
	};

	return {
		read,
		reset: () => {
			pending = null;
		}
	};
};

const savedCountOf = ( count: number ): SavedCount => ( count === Infinity ? "infinite" : count );

const savedDurationOf = ( duration: EffectTiming["duration"] ) => {
	if ( duration === undefined ) return "auto";
	return typeof duration === "number" ? savedCountOf( duration ) : String( duration );
};

const countOf = ( saved: SavedCount ) => ( saved === "infinite" ? Infinity : saved );

export const savedTimingOf = ( timing: EffectTiming ): SavedTiming => ( {
	delay: timing.delay ?? 0,
	endDelay: timing.endDelay ?? 0,
	duration: savedDurationOf( timing.duration ),
	iterations: savedCountOf( timing.iterations ?? 1 ),
	iterationStart: timing.iterationStart ?? 0,
	direction: timing.direction ?? "normal",
	easing: timing.easing ?? "linear",
	fill: timing.fill ?? "auto"
} );

export const effectTimingOf = ( saved: SavedTiming ): EffectTiming => ( {
	...saved,
	duration: saved.duration === "infinite" ? Infinity : saved.duration,
	iterations: countOf( saved.iterations )
} );

const escapedPattern = ( text: string ) => text.replace( /[.*+?^${}()|[\]\\]/g, "\\$&" );

const urlEnd = "(?=[\"'\\\\)\\s,]|$)";

export const urlReplacerOf = ( replacements: ReadonlyMap<string, string> ) => {
	if ( replacements.size === 0 ) return ( text: string ) => text;
	const sources = [ ...replacements.keys() ].sort( ( first, second ) =>
		second.length - first.length
	);
	const pattern = new RegExp( `(?:${sources.map( escapedPattern ).join( "|" )})${urlEnd}`, "g" );
	return ( text: string ) =>
		text.replace( pattern, ( found ) => replacements.get( found ) ?? found );
};

const cssUrl = /url\(\s*(["']?)(https?:\/\/[^"')\s]+)\1\s*\)/g;

export const cssUrlsIn = ( css: string ) =>
	[ ...css.matchAll( cssUrl ) ].flatMap( ( match ) => ( match[2] ? [ match[2] ] : [] ) );

export const isWebUrl = ( url: string ) => /^https?:\/\//.test( url );

const isList = ( value: unknown ) => Array.isArray( value );

const maxFrameLinks = 64;
export const maxAssetUrls = 480;
const maxRecordingParts = 64;

const isSavedFrame = ( value: unknown ): value is SavedFrame =>
	isRecord( value )
	&& isFiniteNumber( value.target )
	&& isFiniteNumber( value.offset )
	&& isSavedRecording( value.recording );

const isSavedImage = ( value: unknown ): value is SavedImage =>
	isRecord( value )
	&& isFiniteNumber( value.target )
	&& isFiniteNumber( value.time )
	&& value.time >= 0;

export const isSavedRecording = ( value: unknown ): value is SavedRecording =>
	isRecord( value )
	&& isFiniteNumber( value.duration )
	&& isRecord( value.viewport )
	&& isFiniteNumber( value.viewport.width )
	&& isFiniteNumber( value.viewport.height )
	&& isRecord( value.document )
	&& isRecord( value.document.root )
	&& value.document.root.kind === "element"
	&& [
		value.detached,
		value.changes,
		value.animations,
		value.media,
		value.svgs,
		value.windowScroll,
		value.elementScroll,
		value.canvases,
		value.hover,
		value.focus,
		value.values,
		value.markers,
		value.assets,
		value.unreadableSheets
	]
		.every( isList )
	&& Array.isArray( value.images )
	&& value.images.every( isSavedImage )
	&& Array.isArray( value.frames )
	&& value.frames.every( isSavedFrame );

const isFrameLink = ( value: unknown ): value is FrameLink =>
	isRecord( value ) && isFiniteNumber( value.target ) && isShortText( value.token );

export const isFrameRecordingSnapshot = ( value: unknown ): value is FrameRecordingSnapshot =>
	isRecord( value )
	&& isFiniteNumber( value.offset )
	&& isSavedRecording( value.recording )
	&& Array.isArray( value.links )
	&& value.links.length <= maxFrameLinks
	&& value.links.every( isFrameLink )
	&& isTextList( value.assetUrls, maxAssetUrls )
	&& value.assetUrls.every( isWebUrl );

export const isFrameRecordingPart = ( value: unknown ): value is FrameRecordingPart =>
	isRecord( value )
	&& typeof value.text === "string"
	&& value.text.length <= recordingPartLength
	&& typeof value.parts === "number"
	&& Number.isSafeInteger( value.parts )
	&& value.parts > 0
	&& value.parts <= maxRecordingParts;
