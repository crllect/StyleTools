import type { LengthUnit } from "../core/elements/units";
import { lengthUnits } from "../core/elements/units";
import { isRecord } from "./persistenceProtocol";

export const loupeRadii = [ 4, 7, 10 ] as const;

export const loupeZooms = [ 6, 10, 14 ] as const;

export const shiftPrecisions = [ 0.5, 0.2, 0.1 ] as const;

export const tabOverflows = [ "scroll", "menu" ] as const;

export type TabOverflow = typeof tabOverflows[number];

export const colorFormats = [ "hex", "rgb", "hsl", "oklch" ] as const;

export type ColorFormat = typeof colorFormats[number];

export const effectiveColorFormat = (
	saved: ColorFormat,
	override: ColorFormat | null
): ColorFormat => override ?? saved;

export type Preferences = {
	loupeRadius: number;
	loupeZoom: number;
	shiftPrecision: number;
	tabOverflow: TabOverflow;
	linkToolsAndViews: boolean;
	pageShortcuts: boolean;
	lengthUnit: LengthUnit;
	colorFormat: ColorFormat;
	countsTextOpacity: boolean;
	copiesJavaScript: boolean;
	scrollsCode: boolean;
	savesEdits: boolean;
	savesVideos: boolean;
	savesText: boolean;
	linksInNewTab: boolean;
};

export const defaultPreferences: Preferences = {
	loupeRadius: 7,
	loupeZoom: 10,
	shiftPrecision: 0.2,
	tabOverflow: "scroll",
	linkToolsAndViews: true,
	pageShortcuts: true,
	lengthUnit: "px",
	colorFormat: "hex",
	countsTextOpacity: true,
	copiesJavaScript: false,
	scrollsCode: true,
	savesEdits: false,
	savesVideos: false,
	savesText: false,
	linksInNewTab: true
};

const storageKey = "preferences";

const oneOf = <Value>( value: unknown, allowed: readonly Value[], fallback: Value ) =>
	allowed.find( ( option ) => option === value ) ?? fallback;

const flag = ( value: unknown, fallback: boolean ) => typeof value === "boolean" ? value : fallback;

export const preferencesFrom = ( stored: unknown ): Preferences => {
	const record = isRecord( stored ) ? stored : {};
	return {
		loupeRadius: oneOf( record.loupeRadius, loupeRadii, defaultPreferences.loupeRadius ),
		loupeZoom: oneOf( record.loupeZoom, loupeZooms, defaultPreferences.loupeZoom ),
		shiftPrecision: oneOf(
			record.shiftPrecision,
			shiftPrecisions,
			defaultPreferences.shiftPrecision
		),
		tabOverflow: oneOf( record.tabOverflow, tabOverflows, defaultPreferences.tabOverflow ),
		linkToolsAndViews: flag( record.linkToolsAndViews, defaultPreferences.linkToolsAndViews ),
		pageShortcuts: flag( record.pageShortcuts, defaultPreferences.pageShortcuts ),
		lengthUnit: oneOf( record.lengthUnit, lengthUnits, defaultPreferences.lengthUnit ),
		colorFormat: oneOf( record.colorFormat, colorFormats, defaultPreferences.colorFormat ),
		countsTextOpacity: flag( record.countsTextOpacity, defaultPreferences.countsTextOpacity ),
		copiesJavaScript: flag( record.copiesJavaScript, defaultPreferences.copiesJavaScript ),
		scrollsCode: flag( record.scrollsCode, defaultPreferences.scrollsCode ),
		savesEdits: flag( record.savesEdits, defaultPreferences.savesEdits ),
		savesVideos: flag( record.savesVideos, defaultPreferences.savesVideos ),
		savesText: flag( record.savesText, defaultPreferences.savesText ),
		linksInNewTab: flag( record.linksInNewTab, defaultPreferences.linksInNewTab )
	};
};

export const loadPreferences = async () =>
	preferencesFrom( ( await chrome.storage.local.get( storageKey ) )[storageKey] );

let queuedSave: Promise<void> = Promise.resolve();

const enqueueSave = ( write: () => Promise<void> ) => {
	const save = queuedSave.then( write );
	queuedSave = save.catch( () => {} );
	return save;
};

export const savePreferences = ( preferences: Preferences ) =>
	enqueueSave( () => chrome.storage.local.set( { [storageKey]: preferences } ) );

export const savePreference = <Key extends keyof Preferences>(
	key: Key,
	value: Preferences[Key]
) => enqueueSave( async () => {
	const current = await loadPreferences();
	await chrome.storage.local.set( { [storageKey]: { ...current, [key]: value } } );
} );

export const watchPreferences = ( onChange: ( preferences: Preferences ) => void ) => {
	const listener = (
		changes: Record<string, chrome.storage.StorageChange>,
		area: chrome.storage.AreaName
	) => {
		const change = changes[storageKey];
		if ( area === "local" && change ) onChange( preferencesFrom( change.newValue ) );
	};
	chrome.storage.onChanged.addListener( listener );
	return () => chrome.storage.onChanged.removeListener( listener );
};
