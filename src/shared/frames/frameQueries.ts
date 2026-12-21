import type { BoxModel } from "../../core/elements/boxModel";
import type { Point } from "../../core/overlay/geometry";
import type { ComponentState } from "../capture/components";
import { componentStates } from "../capture/components";
import type { PageChange } from "../changes";
import { codeChangeKinds, isChangeIdList, maxRevertedChanges } from "../changes";
import type { ColorScan } from "../color/colorScan";
import { isColorScan } from "../color/colorScan";
import type { FrameMotionAction, FrameReplayAction, MotionDetail, MotionRow, RecordingSummary } from "../motion/motion";
import { isFrameMotionAction, isFrameMotionRow, isFrameReplayAction, isMotionDetail, isRecordingSummary } from "../motion/motion";
import { isRecord } from "../persistenceProtocol";
import type { ElementProperties, ElementTree, ElementVariable, TreeEntry, TreeLevel, TreeList } from "../properties";
import { isNodeRef, tokenProperties } from "../properties";
import type { Token, TokenMode, TokenScan, TokenSuggestion } from "../tokens/tokens";
import { frameworks, tokenTypes } from "../tokens/tokens";
import type { StackingLayer, StackingReport, VariableEdit } from "../toolViews";
import { isVariableEdit } from "../toolViews";
import { hasNumbers, isFiniteNumber, isOneOf, isShortText, isTextList } from "../validate";
import type { FrameBox, FrameDescription, FrameMove, FrameRect } from "./frames";
import { isBoxModel, isFrameBoxList, isFrameMove, maxFrameDepth, maxWatchedBoxes } from "./frames";
import { treeWindowSize } from "./treeLists";

type Exchange<Request, Response> = { request: Request; response: Response };

export type FrameChild = { token: string; id: number; selector: string; label: string };

export type FrameChildren = { url: string; label: string; frames: FrameChild[] };

export type NodeSource = { id: number } | { selector: string };

export type TreeAnswer = { kind: "list"; list: TreeList } | { kind: "frame"; token: string };

export type VariableTarget = number | "root";

export type FrameTokens = { label: string; scan: TokenScan };

export type LabeledBox = { box: BoxModel; label: string };

export type FontUse = { family: string; weights: string[]; uses: number; isLoaded: boolean };

export type ScannedNode = { id: number; label: string };

export type FramePageScan = {
	layers: (ScannedNode & { zIndex: number })[];
	overflowing: ScannedNode[];
	fonts: FontUse[];
};

export type StackEntry = ScannedNode & { depth: number };

export type PromotedNode = { selector: string; label: string; box: BoxModel; from: BoxModel };

export type PromoteDirection = "parent" | "child";

export type MotionTargets = {
	targets: { id: number; label: string }[];
	detail: MotionDetail | null;
};

export type FrameQueries = {
	children: Exchange<{}, FrameChildren>;
	treeList: Exchange<{ id: number; start: number; count: number }, TreeAnswer | null>;
	treeLevels: Exchange<{ id: number }, TreeLevel[] | null>;
	rootEntry: Exchange<{}, TreeEntry | null>;
	describeNode: Exchange<{
		source: NodeSource;
		move: FrameMove;
		state: ComponentState | null;
		waitsForVariables: boolean;
	}, FrameDescription | null>;
	boxOf: Exchange<{ id: number }, LabeledBox | null>;
	contentOffset: Exchange<{ id: number }, Point | null>;
	setVariable: Exchange<{ target: VariableTarget; name: string; value: string | null }, boolean>;
	edits: Exchange<{}, VariableEdit[]>;
	setEdits: Exchange<{ edits: VariableEdit[] }, boolean>;
	changes: Exchange<{}, PageChange[]>;
	revertChanges: Exchange<{ ids: string[] }, number>;
	scanTokens: Exchange<{}, FrameTokens | null>;
	usageBoxes: Exchange<{ names: string[] }, FrameRect[]>;
	watchBoxes: Exchange<{ ids: number[] }, FrameBox[]>;
	motionRows: Exchange<{ within: number | null }, MotionRow[]>;
	motionTargets: Exchange<{ id: number }, MotionTargets | null>;
	motionScrub: Exchange<{ id: number; progress: number }, boolean>;
	recordingSummary: Exchange<{}, RecordingSummary | null>;
	scanColors: Exchange<{ countsOpacity: boolean }, ColorScan>;
	pageScan: Exchange<{}, FramePageScan>;
	explainStacking: Exchange<{ selector: string }, StackingReport | null>;
	stackAt: Exchange<{ x: number; y: number }, StackEntry[]>;
	promote: Exchange<
		{ selector: string; direction: PromoteDirection | null },
		PromotedNode | null
	>;
	hideNode: Exchange<{ selector: string; hidden: boolean }, boolean>;
	revealNode: Exchange<{ id: number }, boolean>;
};

export type FrameQueryKind = keyof FrameQueries;

export type FrameQueryOf<Kind extends FrameQueryKind> =
	& { kind: Kind }
	& FrameQueries[Kind]["request"];

export type FrameAnswerOf<Kind extends FrameQueryKind> = FrameQueries[Kind]["response"];

export type AnyFrameQuery = { [Kind in FrameQueryKind]: FrameQueryOf<Kind> }[FrameQueryKind];

export type FrameCommand = { kind: "reset" } | { kind: "motion"; action: FrameMotionAction } | {
	kind: "replay";
	action: FrameReplayAction;
};

export const maxFrameEdits = 200;
export const maxFrameChanges = maxRevertedChanges;
export const maxUsageBoxes = 200;
export const maxFrameMotionRows = 50;
export const maxMotionTargets = 8;
export const maxScannedEntries = 40;
export const maxStackEntries = 14;
const maxFonts = 200;
const maxFontWeights = 20;
const maxStackingLayers = 512;
const maxCompetitors = 200;
const promoteDirections: PromoteDirection[] = [ "parent", "child" ];
const maxUsageNames = 200;
const maxChildFrames = 64;
const maxVariables = 500;
const maxCssLength = 200_000;
const maxAnswerLength = 4_000_000;
const maxTokens = 3000;
const maxSuggestions = 200;
const maxUsedNames = 20_000;
const maxModes = 64;
const maxPathWords = 16;
const maxConditions = 16;

const isId = ( value: unknown ): value is number =>
	Number.isSafeInteger( value ) && Number( value ) >= 0;

const isCount = isId;

const isListOf = <Item>(
	value: unknown,
	maxLength: number,
	isItem: ( item: unknown ) => item is Item
): value is Item[] => Array.isArray( value ) && value.length <= maxLength && value.every( isItem );

const isNullOr = <Value>( value: unknown, isValue: ( item: unknown ) => item is Value ) =>
	value === null || isValue( value );

const isNodeSource = ( value: unknown ): value is NodeSource =>
	isRecord( value ) && ( isId( value.id ) || isShortText( value.selector ) );

const isVariableTarget = ( value: unknown ): value is VariableTarget =>
	value === "root" || isId( value );

const isVariableName = ( value: unknown ): value is string =>
	isShortText( value ) && value.startsWith( "--" );

const requestChecks: { [Kind in FrameQueryKind]: ( query: Record<string, unknown> ) => boolean } = {
	children: () => true,
	treeList: ( { id, start, count } ) => isId( id ) && isCount( start ) && isCount( count ),
	treeLevels: ( { id } ) => isId( id ),
	rootEntry: () => true,
	describeNode: ( { source, move, state, waitsForVariables } ) =>
		isNodeSource( source )
		&& isFrameMove( move )
		&& ( state === null || isOneOf( componentStates, state ) )
		&& typeof waitsForVariables === "boolean",
	boxOf: ( { id } ) => isId( id ),
	contentOffset: ( { id } ) => isId( id ),
	setVariable: ( { target, name, value } ) =>
		isVariableTarget( target ) && isVariableName( name ) && isNullOr( value, isShortText ),
	edits: () => true,
	setEdits: ( { edits } ) => isListOf( edits, maxFrameEdits, isVariableEdit ),
	changes: () => true,
	revertChanges: ( { ids } ) => isChangeIdList( ids ),
	scanTokens: () => true,
	usageBoxes: ( { names } ) => isListOf( names, maxUsageNames, isVariableName ),
	watchBoxes: ( { ids } ) => isListOf( ids, maxWatchedBoxes, isId ),
	motionRows: ( { within } ) => isNullOr( within, isId ),
	motionTargets: ( { id } ) => isId( id ),
	motionScrub: ( { id, progress } ) =>
		isId( id ) && isFiniteNumber( progress ) && progress >= 0 && progress <= 1,
	recordingSummary: () => true,
	scanColors: ( { countsOpacity } ) => typeof countsOpacity === "boolean",
	pageScan: () => true,
	explainStacking: ( { selector } ) => isShortText( selector ),
	stackAt: ( { x, y } ) => isFiniteNumber( x ) && isFiniteNumber( y ),
	promote: ( { selector, direction } ) =>
		isShortText( selector )
		&& ( direction === null || isOneOf( promoteDirections, direction ) ),
	hideNode: ( { selector, hidden } ) => isShortText( selector ) && typeof hidden === "boolean",
	revealNode: ( { id } ) => isId( id )
};

const isQueryKind = ( value: unknown ): value is FrameQueryKind =>
	typeof value === "string" && Object.hasOwn( requestChecks, value );

export const isFrameQuery = ( value: unknown ): value is AnyFrameQuery =>
	isRecord( value ) && isQueryKind( value.kind ) && requestChecks[value.kind]( value );

export const isFrameCommand = ( value: unknown ): value is FrameCommand =>
	isRecord( value )
	&& ( value.kind === "reset"
		|| ( value.kind === "motion" && isFrameMotionAction( value.action ) )
		|| ( value.kind === "replay" && isFrameReplayAction( value.action ) ) );

const isOwnRef = ( token: string ) => ( value: unknown ) =>
	isNodeRef( value ) && value.frame === token;

const isTreeEntryOf = ( token: string ) => ( value: unknown ): value is TreeEntry =>
	isRecord( value )
	&& isOwnRef( token )( value.node )
	&& isShortText( value.name )
	&& isShortText( value.hint )
	&& isCount( value.childCount );

const isTreeListOf = ( token: string ) => ( value: unknown ): value is TreeList =>
	isRecord( value )
	&& isListOf( value.entries, treeWindowSize, isTreeEntryOf( token ) )
	&& isCount( value.start )
	&& isCount( value.childCount );

const isTreeLevelOf = ( token: string ) => ( value: unknown ): value is TreeLevel =>
	isRecord( value )
	&& isTreeEntryOf( token )( value.parent )
	&& isTreeListOf( token )( value.children );

const maxTreeDepth = 512;

const isTreeLevelsOf = ( token: string ) => ( value: unknown ): value is TreeLevel[] =>
	isListOf( value, maxTreeDepth, isTreeLevelOf( token ) );

const isElementTreeOf = ( token: string ) => ( value: unknown ): value is ElementTree =>
	isRecord( value ) && isOwnRef( token )( value.selected ) && isTreeLevelsOf( token )(
		value.levels
	);

const isDefinedIn = ( value: unknown ) =>
	value === null
	|| ( isRecord( value ) && isShortText( value.selector ) && isShortText( value.source ) );

const isElementVariable = ( value: unknown ): value is ElementVariable =>
	isRecord( value )
	&& isVariableName( value.name )
	&& isShortText( value.value )
	&& isShortText( value.declared )
	&& isDefinedIn( value.definedIn )
	&& isCount( value.depth )
	&& typeof value.edited === "boolean";

const isTokenNames = ( value: unknown ) =>
	isRecord( value )
	&& Object.entries( value ).every( ( [ property, names ] ) =>
		isOneOf( tokenProperties, property ) && isTextList( names, maxPathWords )
	);

const sectionKeys = [ "box", "position", "layout", "appearance", "fontBases", "distances" ];

const isElementPropertiesOf = ( token: string ) => ( value: unknown ): value is ElementProperties =>
	isRecord( value )
	&& [ value.tag, value.kind, value.name, value.shortName, value.selector, value.shadowNote ]
		.every(
			isShortText
		)
	&& isTextList( value.framePath, maxFrameDepth )
	&& typeof value.css === "string"
	&& value.css.length <= maxCssLength
	&& isElementTreeOf( token )( value.tree )
	&& sectionKeys.every( ( key ) => isRecord( value[key] ) )
	&& ( value.text === null || isRecord( value.text ) )
	&& isCount( value.animationCount )
	&& ( value.forcedState === undefined || isOneOf( componentStates, value.forcedState ) )
	&& ( value.variables === undefined
		|| isListOf( value.variables, maxVariables, isElementVariable ) )
	&& isTokenNames( value.tokenNames )
	&& typeof value.isFollowed === "boolean";

const isDescriptionOf = ( token: string ) => ( value: unknown ): value is FrameDescription =>
	isRecord( value ) && isElementPropertiesOf( token )( value.properties ) && isBoxModel(
		value.box
	);

const isFrameChild = ( value: unknown ): value is FrameChild =>
	isRecord( value ) && isShortText( value.token ) && isId( value.id ) && isShortText(
		value.selector
	) && isShortText( value.label );

const isFrameChildren = ( value: unknown ): value is FrameChildren =>
	isRecord( value )
	&& isShortText( value.url )
	&& isShortText( value.label )
	&& isListOf( value.frames, maxChildFrames, isFrameChild );

const isTreeAnswerOf = ( token: string ) => ( value: unknown ): value is TreeAnswer =>
	isRecord( value )
	&& ( ( value.kind === "list" && isTreeListOf( token )( value.list ) )
		|| ( value.kind === "frame" && isShortText( value.token ) ) );

const isFrameRect = ( value: unknown ): value is FrameRect =>
	hasNumbers( value, [ "left", "top", "width", "height" ] );

const isTokenMode = ( value: unknown ): value is TokenMode =>
	isRecord( value )
	&& isShortText( value.selector )
	&& isTextList( value.conditions, maxConditions )
	&& isShortText( value.value );

const isVariableOrUtilityName = ( value: unknown ) => isShortText( value ) && value.length > 0;

const isToken = ( value: unknown ): value is Token =>
	isRecord( value )
	&& isVariableOrUtilityName( value.name )
	&& isTextList( value.path, maxPathWords )
	&& isOneOf( tokenTypes, value.type )
	&& isShortText( value.value )
	&& isShortText( value.resolved )
	&& isNullOr( value.hex, isShortText )
	&& isNullOr( value.pixels, isFiniteNumber )
	&& isListOf( value.modes, maxModes, isTokenMode )
	&& isCount( value.usage )
	&& ( value.source === "variable" || value.source === "utility" )
	&& isNullOr( value.hiddenBy, isShortText );

const isTokenSuggestion = ( value: unknown ): value is TokenSuggestion =>
	isRecord( value )
	&& isShortText( value.value )
	&& ( value.type === "color" || value.type === "dimension" )
	&& isNullOr( value.hex, isShortText )
	&& isNullOr( value.pixels, isFiniteNumber )
	&& isTextList( value.names, maxTokens )
	&& isCount( value.usage );

const isUses = ( value: unknown ) =>
	isRecord( value )
	&& Object.keys( value ).length <= maxUsedNames
	&& Object.values( value ).every( isCount );

export const isTokenScan = ( value: unknown ): value is TokenScan =>
	isRecord( value )
	&& isShortText( value.url )
	&& isListOf( value.frameworks, frameworks.length, ( item ) => isOneOf( frameworks, item ) )
	&& isListOf( value.tokens, maxTokens, isToken )
	&& isUses( value.usesByName )
	&& isListOf( value.suggestions, maxSuggestions, isTokenSuggestion )
	&& isCount( value.unreadableSheets )
	&& typeof value.capped === "boolean";

const isFrameTokens = ( value: unknown ): value is FrameTokens =>
	isRecord( value ) && isShortText( value.label ) && isTokenScan( value.scan );

const isBoolean = ( value: unknown ): value is boolean => typeof value === "boolean";

const isScannedNode = ( value: unknown ): value is ScannedNode =>
	isRecord( value ) && isId( value.id ) && isShortText( value.label );

const isFontUse = ( value: unknown ): value is FontUse =>
	isRecord( value )
	&& isShortText( value.family )
	&& isTextList( value.weights, maxFontWeights )
	&& isCount( value.uses )
	&& typeof value.isLoaded === "boolean";

const isFramePageScan = ( value: unknown ): value is FramePageScan =>
	isRecord( value )
	&& isListOf(
		value.layers,
		maxScannedEntries,
		( layer ): layer is FramePageScan["layers"][number] =>
			isScannedNode( layer ) && isFiniteNumber( Reflect.get( layer, "zIndex" ) )
	)
	&& isListOf( value.overflowing, maxScannedEntries, isScannedNode )
	&& isListOf( value.fonts, maxFonts, isFontUse );

const isStackingLayer = ( value: unknown ): value is StackingLayer =>
	isRecord( value )
	&& isShortText( value.name )
	&& isShortText( value.zIndex )
	&& isShortText( value.reason );

const isCompetitor = ( value: unknown ) =>
	isRecord( value )
	&& isShortText( value.name )
	&& isShortText( value.zIndex )
	&& typeof value.isSelf === "boolean";

const isStackingReport = ( value: unknown ): value is StackingReport =>
	isRecord( value )
	&& isShortText( value.name )
	&& isShortText( value.zIndex )
	&& ( value.works === null || typeof value.works === "boolean" )
	&& isShortText( value.fix )
	&& isNullOr( value.ownContext, isShortText )
	&& isNullOr( value.coveredBy, isStackingLayer )
	&& isNullOr( value.trappedIn, isStackingLayer )
	&& isListOf( value.contexts, maxStackingLayers, isStackingLayer )
	&& Array.isArray( value.competitors )
	&& value.competitors.length <= maxCompetitors
	&& value.competitors.every( isCompetitor )
	&& isCount( value.competitorCount );

const isStackEntry = ( value: unknown ): value is StackEntry =>
	isScannedNode( value ) && isCount( Reflect.get( value, "depth" ) );

const isPromotedNode = ( value: unknown ): value is PromotedNode =>
	isRecord( value )
	&& isShortText( value.selector )
	&& isShortText( value.label )
	&& isBoxModel( value.box )
	&& isBoxModel( value.from );

const isFrameChangeOf = ( token: string ) => ( value: unknown ): value is PageChange =>
	isRecord( value )
	&& isShortText( value.id )
	&& isOneOf( codeChangeKinds, value.kind )
	&& isShortText( value.label )
	&& isShortText( value.detail )
	&& ( value.node === null || isOwnRef( token )( value.node ) )
	&& value.frame === null;

const isMotionTarget = ( value: unknown ): value is MotionTargets["targets"][number] =>
	isRecord( value ) && isId( value.id ) && isShortText( value.label );

const isMotionTargets = ( value: unknown ): value is MotionTargets =>
	isRecord( value )
	&& isListOf( value.targets, maxMotionTargets, isMotionTarget )
	&& isNullOr( value.detail, isMotionDetail );

const answerChecks: {
	[Kind in FrameQueryKind]: ( token: string ) => ( value: unknown ) => boolean;
} = {
	children: () => isFrameChildren,
	treeList: ( token ) => ( value ) => isNullOr( value, isTreeAnswerOf( token ) ),
	treeLevels: ( token ) => ( value ) => isNullOr( value, isTreeLevelsOf( token ) ),
	rootEntry: ( token ) => ( value ) => isNullOr( value, isTreeEntryOf( token ) ),
	describeNode: ( token ) => ( value ) => isNullOr( value, isDescriptionOf( token ) ),
	boxOf: () => ( value ) =>
		value === null
		|| ( isRecord( value ) && isBoxModel( value.box ) && isShortText( value.label ) ),
	contentOffset: () => ( value ) => value === null || hasNumbers( value, [ "x", "y" ] ),
	setVariable: () => isBoolean,
	edits: () => ( value ) => isListOf( value, maxFrameEdits, isVariableEdit ),
	setEdits: () => isBoolean,
	changes: ( token ) => ( value ) => isListOf( value, maxFrameChanges, isFrameChangeOf( token ) ),
	revertChanges: () => isCount,
	scanTokens: () => ( value ) => isNullOr( value, isFrameTokens ),
	usageBoxes: () => ( value ) => isListOf( value, maxUsageBoxes, isFrameRect ),
	watchBoxes: () => isFrameBoxList,
	motionRows: () => ( value ) => isListOf( value, maxFrameMotionRows, isFrameMotionRow ),
	motionTargets: () => ( value ) => isNullOr( value, isMotionTargets ),
	motionScrub: () => isBoolean,
	recordingSummary: () => ( value ) => isNullOr( value, isRecordingSummary ),
	scanColors: () => isColorScan,
	pageScan: () => isFramePageScan,
	explainStacking: () => ( value ) => isNullOr( value, isStackingReport ),
	stackAt: () => ( value ) => isListOf( value, maxStackEntries, isStackEntry ),
	promote: () => ( value ) => isNullOr( value, isPromotedNode ),
	hideNode: () => isBoolean,
	revealNode: () => isBoolean
};

const fitsInAnswer = ( value: unknown ) => {
	try {
		return ( JSON.stringify( value ) ?? "" ).length <= maxAnswerLength;
	} catch {
		return false;
	}
};

export const isFrameAnswer = <Kind extends FrameQueryKind>(
	kind: Kind,
	token: string,
	value: unknown
): value is FrameAnswerOf<Kind> => fitsInAnswer( value ) && answerChecks[kind]( token )( value );
