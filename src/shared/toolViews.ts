import type { ColorScheme } from "./color/colorScheme";
import { isColorScheme } from "./color/colorScheme";
import type { ElementAnchor } from "./elementAnchor";
import { isElementAnchor } from "./elementAnchor";
import { isRecord } from "./persistenceProtocol";
import { isFiniteNumber, isOneOf, isShortText } from "./validate";

export const measureShapes = [ "rectangle", "line", "circle" ] as const;

export const measureUnits = [ "px", "rem" ] as const;

export const visions = [
	"none",
	"protanopia",
	"deuteranopia",
	"tritanopia",
	"achromatopsia"
] as const;

export type Vision = typeof visions[number];

export const visionLabels: Record<Vision, string> = {
	none: "Off",
	protanopia: "Protanopia",
	deuteranopia: "Deuteranopia",
	tritanopia: "Tritanopia",
	achromatopsia: "Achromatopsia"
};

export type MeasureShape = typeof measureShapes[number];

export type MeasureUnit = typeof measureUnits[number];

export type MeasureOptions = {
	snapsToEdges: boolean;
	snapsToGrid: boolean;
	gridSize: number;
	snapsToCenter: boolean;
	snapsToExtended: boolean;
	snapsFromEdges: boolean;
	snapsFromCenter: boolean;
	snapsToBoxes: boolean;
	snapsToPixels: boolean;
	snapsToMeasurements: boolean;
	edgeRulersVisible: boolean;
};

export const defaultMeasureOptions: MeasureOptions = {
	snapsToEdges: true,
	snapsToGrid: false,
	gridSize: 8,
	snapsToCenter: false,
	snapsToExtended: false,
	snapsFromEdges: true,
	snapsFromCenter: true,
	snapsToBoxes: true,
	snapsToPixels: true,
	snapsToMeasurements: true,
	edgeRulersVisible: true
};

export type MeasureSwitch = Exclude<keyof MeasureOptions, "gridSize">;

export type MeasurePoint = { label: string; x: number; y: number };

export type MeasureSize = { label: string; pixels?: number; text?: string };

export type MeasureEntry = {
	index: number;
	shape: MeasureShape;
	isSelected: boolean;
	points: MeasurePoint[];
	sizes: MeasureSize[];
	fontBases: { root: number; element: number };
};

export type MeasureState = {
	shape: MeasureShape;
	unit: MeasureUnit;
	options: MeasureOptions;
	rootFontSize: number;
	measurements: MeasureEntry[];
};

export type MeasureAction =
	| { kind: "shape"; shape: MeasureShape }
	| { kind: "unit"; unit: MeasureUnit }
	| { kind: "option"; key: keyof MeasureOptions; value: boolean | number }
	| { kind: "select"; index: number | null }
	| { kind: "delete"; index: number }
	| { kind: "clearAll" };

export type PageListName = "layers" | "overflowing";

export type PageEntry = { label: string; index: number; frame: string | null };

export type StackingLayer = { name: string; zIndex: string; reason: string };

export type StackingReport = {
	name: string;
	zIndex: string;
	works: boolean | null;
	fix: string;
	ownContext: string | null;
	coveredBy: StackingLayer | null;
	trappedIn: StackingLayer | null;
	contexts: StackingLayer[];
	competitors: { name: string; zIndex: string; isSelf: boolean }[];
	competitorCount: number;
};

export type PageState = {
	outlined: boolean;
	cssDisabled: boolean;
	shadowRootsOpen: boolean;
	colorScheme: ColorScheme | null;
	baselineVisible: boolean;
	baselineStep: number;
	layers: PageEntry[];
	overflowing: PageEntry[];
	fonts: string[];
	explanation: StackingReport | null;
	isPicking: boolean;
	vision: Vision;
};

export type PageAction =
	| { kind: "outlined" | "cssDisabled" | "shadowRootsOpen" | "baselineVisible"; value: boolean }
	| { kind: "baselineStep"; value: number }
	| { kind: "colorScheme"; value: ColorScheme | null }
	| { kind: "vision"; value: Vision }
	| { kind: "rescan" }
	| { kind: "pickStacking" }
	| { kind: "highlight"; list: PageListName; index: number | null }
	| { kind: "reveal"; list: PageListName; index: number };

export type ToolViewName = "Ruler" | "Page";

export type ToolViewAction = { tool: "Ruler"; action: MeasureAction } | {
	tool: "Page";
	action: PageAction;
};

const measureOptionKeys = Object.keys( defaultMeasureOptions ) as (keyof MeasureOptions)[];

export const measureOptionsFrom = ( saved: Record<string, unknown> ): MeasureOptions => ( {
	...defaultMeasureOptions,
	...Object.fromEntries(
		measureOptionKeys
			.filter( ( key ) => typeof saved[key] === typeof defaultMeasureOptions[key] )
			.map( ( key ) => [ key, saved[key] ] )
	)
} );

const isMeasureAction = ( value: unknown ): value is MeasureAction => {
	if ( !isRecord( value ) ) return false;
	if ( value.kind === "shape" ) return isOneOf( measureShapes, value.shape );
	if ( value.kind === "unit" ) return isOneOf( measureUnits, value.unit );
	if ( value.kind === "option" ) {
		return isOneOf( measureOptionKeys, value.key )
			&& ( typeof value.value === "boolean" || isFiniteNumber( value.value ) );
	}
	if ( value.kind === "select" ) return value.index === null || isFiniteNumber( value.index );
	if ( value.kind === "delete" ) return isFiniteNumber( value.index );
	return value.kind === "clearAll";
};

const pageSwitches = [ "outlined", "cssDisabled", "shadowRootsOpen", "baselineVisible" ];
const pageLists: PageListName[] = [ "layers", "overflowing" ];

const isPageAction = ( value: unknown ): value is PageAction => {
	if ( !isRecord( value ) ) return false;
	if ( isOneOf( pageSwitches, value.kind ) ) return typeof value.value === "boolean";
	if ( value.kind === "baselineStep" ) return isFiniteNumber( value.value );
	if ( value.kind === "colorScheme" ) return value.value === null || isColorScheme( value.value );
	if ( value.kind === "vision" ) return isOneOf( visions, value.value );
	if ( value.kind === "highlight" ) {
		return isOneOf( pageLists, value.list )
			&& ( value.index === null || isFiniteNumber( value.index ) );
	}
	if ( value.kind === "reveal" ) {
		return isOneOf( pageLists, value.list ) && isFiniteNumber( value.index );
	}
	return value.kind === "rescan" || value.kind === "pickStacking";
};

export const isToolViewAction = ( value: unknown ): value is ToolViewAction =>
	isRecord( value )
	&& ( ( value.tool === "Ruler" && isMeasureAction( value.action ) )
		|| ( value.tool === "Page" && isPageAction( value.action ) ) );

export type VariableEdit = {
	id: string;
	target: "root" | ElementAnchor;
	name: string;
	value: string;
	before: string;
};

export const variableEditId = /^[a-z\d]{1,16}$/;

export const isVariableEdit = ( value: unknown ): value is VariableEdit =>
	isRecord( value )
	&& typeof value.id === "string"
	&& variableEditId.test( value.id )
	&& ( value.target === "root" || isElementAnchor( value.target ) )
	&& isShortText( value.name )
	&& String( value.name ).startsWith( "--" )
	&& isShortText( value.value )
	&& isShortText( value.before );
