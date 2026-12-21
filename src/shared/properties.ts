import type { FontBases } from "../core/elements/units";
import type { ComponentState } from "./capture/components";
export type Sides = { top: number; right: number; bottom: number; left: number };

export type Corners = {
	topLeft: number;
	topRight: number;
	bottomRight: number;
	bottomLeft: number;
};

export type CssSides = { top: string; right: string; bottom: string; left: string };

export type Declaration = { property: string; value: string };

export type CssColor = { hex: string; opacity: number; css: string };

export type BoxProperties = {
	width: number;
	height: number;
	cssWidth: string;
	cssHeight: string;
	minWidth: string;
	maxWidth: string;
	minHeight: string;
	maxHeight: string;
	margin: Sides;
	cssMargin: CssSides;
	padding: Sides;
	cssPadding: CssSides;
	boxSizing: string;
};

export type PositionProperties = {
	position: string;
	inset: CssSides | null;
	usedInset: Sides | null;
	offset: { x: number; y: number };
	transform: Declaration[];
};

export type FlexProperties = {
	direction: string;
	wrap: string;
	justifyContent: string;
	alignItems: string;
};

export type GridProperties = {
	columns: string;
	rows: string;
	justifyItems: string;
	alignItems: string;
};

export type LayoutProperties = {
	display: string;
	flex: FlexProperties | null;
	grid: GridProperties | null;
	gap: { row: string; column: string } | null;
	item: Declaration[];
};

export type BorderSide = { width: number; style: string } & CssColor;

export type Border = { top: BorderSide; right: BorderSide; bottom: BorderSide; left: BorderSide };

export type BoxShadow = {
	x: number;
	y: number;
	blur: number;
	spread: number;
	hex: string;
	opacity: number;
	inset: boolean;
};

export type AppearanceProperties = {
	opacity: number;
	mixBlendMode: string;
	overflow: string;
	radius: Corners;
	background: { color: CssColor | null; images: string[] };
	border: Border | null;
	boxShadow: BoxShadow[];
	filter: string;
	backdropFilter: string;
};

export type TextProperties = {
	fontFamily: string;
	fontWeight: number;
	fontSize: number;
	parentFontSize: number;
	lineHeight: number | "normal";
	letterSpacing: number | "normal";
	align: string;
	decoration: string;
	transform: string;
	hex: string;
	opacity: number;
	preview: string;
	backgroundHex: string | null;
	seenHex: string | null;
};

export type NodeRef = { frame: string | null; id: number };

export type TreeEntry = { node: NodeRef; name: string; hint: string; childCount: number };

export type TreeList = { entries: TreeEntry[]; start: number; childCount: number };

export type TreeLevel = { parent: TreeEntry; children: TreeList };

export type ElementTree = { selected: NodeRef; levels: TreeLevel[] };

export type SiblingGap = { name: string; axis: "vertical" | "horizontal"; gap: number };

export type Distances = {
	parent: Sides | null;
	previous: SiblingGap | null;
	next: SiblingGap | null;
	collapsed: { top: boolean; bottom: boolean };
};

export type DefinedIn = { selector: string; source: string };

export type ElementVariable = {
	name: string;
	value: string;
	declared: string;
	definedIn: DefinedIn | null;
	depth: number;
	edited: boolean;
};

export const tokenProperties = [
	"background-color",
	"border-color",
	"color",
	"font-size",
	"border-radius"
] as const;

export type TokenProperty = typeof tokenProperties[number];

export type TokenNames = Partial<Record<TokenProperty, string[]>>;

export type ElementProperties = {
	tag: string;
	kind: string;
	name: string;
	shortName: string;
	selector: string;
	framePath: string[];
	box: BoxProperties;
	position: PositionProperties;
	layout: LayoutProperties;
	appearance: AppearanceProperties;
	text: TextProperties | null;
	fontBases: FontBases;
	css: string;
	tree: ElementTree;
	distances: Distances;
	animationCount: number;
	shadowNote: string;
	forcedState?: ComponentState;
	variables?: ElementVariable[];
	tokenNames: TokenNames;
	isFollowed: boolean;
};

export type DescribedElement = Omit<ElementProperties, "tokenNames" | "isFollowed" | "tree">;

const maxFrameTokenLength = 64;

export const isNodeRef = ( value: unknown ): value is NodeRef => {
	if ( typeof value !== "object" || value === null ) return false;
	const { frame, id } = value as Record<string, unknown>;
	return Number.isSafeInteger( id )
		&& Number( id ) >= 0
		&& ( frame === null
			|| ( typeof frame === "string" && frame.length <= maxFrameTokenLength ) );
};

export const shorthandOf = ( values: string[] ) => {
	const [ top = "", right = top, bottom = top, left = right ] = values;
	if ( left !== right ) return `${top} ${right} ${bottom} ${left}`;
	if ( bottom !== top ) return `${top} ${right} ${bottom}`;
	return right === top ? top : `${top} ${right}`;
};

export const nodeKeyOf = ( { frame, id }: NodeRef ) => `${frame ?? ""}:${id}`;
