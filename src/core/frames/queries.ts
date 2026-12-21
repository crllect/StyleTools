import type { AnyFrameQuery, FrameAnswerOf, FrameChild, FrameCommand, FramePageScan, FrameQueryKind, FrameQueryOf, LabeledBox, MotionTargets, NodeSource, PromotedNode, VariableTarget } from "../../shared/frames/frameQueries";
import { maxFrameChanges, maxFrameEdits, maxFrameMotionRows, maxMotionTargets, maxUsageBoxes } from "../../shared/frames/frameQueries";
import type { FrameDescription, FrameMove, FrameRect } from "../../shared/frames/frames";
import type { FrameMotionAction } from "../../shared/motion/motion";
import type { ElementProperties } from "../../shared/properties";
import { sendRequest } from "../../shared/protocol";
import type { Token, TokenScan } from "../../shared/tokens/tokens";
import type { VariableEdit } from "../../shared/toolViews";
import type { MotionTarget } from "../../tools/motion/motionTarget";
import { elementsOf } from "../../tools/motion/motionTarget";
import type { FrameReplica } from "../../tools/motion/recording/frameRecording";
import type { ElementEntry } from "../../tools/page/pageScan";
import { findFonts, findLayers, findOverflowingElements } from "../../tools/page/pageScan";
import { explainStacking } from "../../tools/page/stacking";
import { adjust, promote } from "../capture/promote";
import { scanColors } from "../color/colorScan";
import { boxModelOf } from "../elements/boxModel";
import { createTreeReader } from "../elements/elementExtras";
import { createElementVariables } from "../elements/elementVariables";
import { createNodeIds } from "../elements/nodeIds";
import { describeElement } from "../elements/properties";
import { tokenNamesOf } from "../elements/tokenNames";
import { stackAt } from "../input/stackPicker";
import { relativeOf } from "../input/walk";
import { createChanges } from "../page/changeSources";
import { pinChanges, variableChanges } from "../page/liveChanges";
import { deepSelectorFor, resolveDeepSelector, shortNameOf } from "../selectors/selector";
import { overrideInlineStyle } from "../styles/inlineStyle";
import { createPageStyles } from "../styles/pageStyles";
import type { StatePins } from "../styles/statePins";
import { createVariableEdits } from "../styles/variableEdits";
import type { TokenUsage } from "../tokens/scan";
import { scanTokens, withEditedValue } from "../tokens/scan";
import { createBoxWatch } from "./boxWatch";
import { framePathHere } from "./frameLabels";
import { contentOffsetOf, isFrameElement } from "./frames";
import { allElements, isOwnHost, parentAcrossShadows } from "./shadowRoots";

type Handlers = {
	[Kind in FrameQueryKind]: (
		query: FrameQueryOf<Kind>
	) => FrameAnswerOf<Kind> | Promise<FrameAnswerOf<Kind>>;
};

export type FrameQueries = ReturnType<typeof createFrameQueries>;

const ancestorOf = ( element: Element | null, levelsUp: number ) => {
	let current = element;
	for ( let level = 0; current && level < levelsUp; level++ ) {
		current = parentAcrossShadows( current );
	}
	return current;
};

const moveFrom = ( element: Element | null, move: FrameMove ) => {
	if ( move.kind === "up" ) return ancestorOf( element, move.levels );
	const relative = element ? relativeOf( element, move.direction ) : null;
	relative?.scrollIntoView( { block: "nearest", inline: "nearest" } );
	return relative;
};

const rectOf = ( element: Element ): FrameRect => {
	const { left, top, width, height } = element.getBoundingClientRect();
	return { left, top, width, height };
};

const frameLabel = () => framePathHere( shortNameOf ).join( " › " );

const pageAddress = () => `${location.origin}${location.pathname}`;

type FrameMotionParts = { motion: MotionTarget; replica: FrameReplica };

export const createFrameQueries = (
	token: string,
	pins: StatePins,
	{ motion, replica }: FrameMotionParts
) => {
	const reader = createTreeReader( createNodeIds(), token );
	const pageStyles = createPageStyles();
	let edits = createVariableEdits( pageStyles, [] );
	const variables = createElementVariables( ( element, name ) => edits.has( element, name ) );
	let usage: TokenUsage = new Map();
	let lastScan: TokenScan | null = null;
	const boxWatch = createBoxWatch( {
		elementOf: reader.elementOf,
		report: ( update ) => void sendRequest( { type: "frameBoxes", ...update } )
	} );

	const ownChanges = createChanges( [
		() => variableChanges( edits, reader.refOf )(),
		pinChanges( pins, reader.refOf )
	] );

	const elementFrom = ( source: NodeSource ) =>
		"id" in source ? reader.elementOf( source.id ) : resolveDeepSelector( source.selector );

	const propertiesOf = ( element: Element, hasVariables: boolean ): ElementProperties => ( {
		...describeElement( element, framePathHere( shortNameOf ) ),
		tree: reader.treeOf( element ),
		forcedState: pins.stateOf( element ),
		...( hasVariables ? { variables: variables.of( element ) } : {} ),
		tokenNames: tokenNamesOf( element, variables.cascade() ),
		isFollowed: false
	} );

	const describeNode = async (
		{ source, move, state, waitsForVariables }: FrameQueryOf<"describeNode">
	): Promise<FrameDescription | null> => {
		const element = moveFrom( elementFrom( source ), move );
		if ( !element ) return null;
		if ( state ) await pins.pin( element, state );
		if ( !variables.isReady() ) {
			const preparing = variables.prepare();
			if ( waitsForVariables ) await preparing;
		}
		return {
			properties: propertiesOf( element, variables.isReady() || waitsForVariables ),
			box: boxModelOf( element )
		};
	};

	const childFrames = (): FrameChild[] =>
		allElements().filter( isFrameElement ).flatMap( ( frame ) => {
			const child = window.styleToolsBootstrap?.tokenOfFrame( frame ) ?? null;
			return child
				? [ {
					token: child,
					id: reader.refOf( frame ).id,
					selector: deepSelectorFor( frame ),
					label: shortNameOf( frame )
				} ]
				: [];
		} );

	const targetOf = ( target: VariableTarget ) =>
		target === "root" ? "root" : reader.elementOf( target );

	const setVariable = ( { target, name, value }: FrameQueryOf<"setVariable"> ) => {
		const resolved = targetOf( target );
		if ( !resolved ) return false;
		if ( value === null ) edits.remove( resolved, name );
		else edits.set( resolved, name, value );
		return true;
	};

	const replaceEdits = ( saved: VariableEdit[] ) => {
		edits.reset();
		edits = createVariableEdits( pageStyles, saved );
		return true;
	};

	const withRootEdits = ( scan: TokenScan ): TokenScan => {
		const edited = new Map(
			edits.list().flatMap( ( edit ) =>
				edit.target === "root" ? [ [ edit.name, edit.value ] as const ] : []
			)
		);
		if ( edited.size === 0 ) return scan;
		const withEdit = ( token: Token ) => {
			const value = edited.get( token.name );
			return value === undefined ? token : withEditedValue( token, value );
		};
		return { ...scan, tokens: scan.tokens.map( withEdit ) };
	};

	const scan = async () => {
		const scanned = await scanTokens( isOwnHost );
		usage = scanned.usage;
		lastScan = withRootEdits( scanned.scan );
		return lastScan;
	};

	const usageBoxes = ( { names }: FrameQueryOf<"usageBoxes"> ) =>
		[ ...new Set( names.flatMap( ( name ) => [ ...usage.get( name ) ?? [] ] ) ) ]
			.filter( ( element ) => element.isConnected )
			.slice( 0, maxUsageBoxes )
			.map( rectOf );

	const boxOf = ( { id }: { id: number } ): LabeledBox | null => {
		const element = reader.elementOf( id );
		return element ? { box: boxModelOf( element ), label: shortNameOf( element ) } : null;
	};

	const motionRows = ( { within }: FrameQueryOf<"motionRows"> ) => {
		const scope = within === null ? null : reader.elementOf( within );
		return within !== null && !scope ? [] : motion.rows( scope ).slice( 0, maxFrameMotionRows );
	};

	const motionTargets = ( { id }: FrameQueryOf<"motionTargets"> ): MotionTargets | null => {
		const moving = motion.movingById( id );
		if ( !moving ) return null;
		return {
			targets: elementsOf( moving )
				.filter( ( element ) => element.isConnected )
				.slice( 0, maxMotionTargets )
				.map( ( element ) => ( {
					id: reader.refOf( element ).id,
					label: shortNameOf( element )
				} ) ),
			detail: motion.detailOf( moving )
		};
	};

	const hiddenNodes = new Map<string, () => void>();

	const hideNode = ( { selector, hidden }: FrameQueryOf<"hideNode"> ) => {
		hiddenNodes.get( selector )?.();
		hiddenNodes.delete( selector );
		const element = hidden ? resolveDeepSelector( selector ) : null;
		if ( element ) {
			hiddenNodes.set( selector, overrideInlineStyle( element, { opacity: "0" } ) );
		}
		return !hidden || element !== null;
	};

	const showHiddenNodes = () => {
		hiddenNodes.forEach( ( restore ) => restore() );
		hiddenNodes.clear();
	};

	const scannedNode = ( { element, label }: ElementEntry ) => ( {
		id: reader.refOf( element ).id,
		label
	} );

	const pageScan = (): FramePageScan => ( {
		layers: findLayers( isOwnHost ).map( ( layer ) => ( {
			...scannedNode( layer ),
			zIndex: layer.zIndex
		} ) ),
		overflowing: findOverflowingElements( isOwnHost ).map( scannedNode ),
		fonts: findFonts( isOwnHost )
	} );

	const promoteNode = (
		{ selector, direction }: FrameQueryOf<"promote">
	): PromotedNode | null => {
		const element = resolveDeepSelector( selector );
		if ( !element ) return null;
		const target = direction ? adjust( element, direction ) : promote( element );
		return {
			selector: deepSelectorFor( target ),
			label: shortNameOf( target ),
			box: boxModelOf( target ),
			from: boxModelOf( element )
		};
	};

	const explainNode = ( { selector }: FrameQueryOf<"explainStacking"> ) => {
		const element = resolveDeepSelector( selector );
		return element ? explainStacking( element, isOwnHost ) : null;
	};

	const stackHere = ( point: FrameQueryOf<"stackAt"> ) =>
		stackAt( isOwnHost, point ).map( ( { element, depth } ) => ( {
			id: reader.refOf( element ).id,
			label: shortNameOf( element ),
			depth
		} ) );

	const revealNode = ( { id }: FrameQueryOf<"revealNode"> ) => {
		const element = reader.elementOf( id );
		element?.scrollIntoView( { block: "center" } );
		return element !== null;
	};

	const handlers: Handlers = {
		children: () => ( { url: pageAddress(), label: frameLabel(), frames: childFrames() } ),
		treeList: ( { id, start, count } ) => {
			const child = reader.childFrameOf( id );
			if ( child ) return { kind: "frame", token: child };
			const list = reader.childListOf( id, start, count );
			return list ? { kind: "list", list } : null;
		},
		treeLevels: ( { id } ) => reader.levelsTo( id ),
		rootEntry: () => reader.rootEntry(),
		describeNode,
		boxOf,
		contentOffset: ( { id } ) => {
			const element = reader.elementOf( id );
			return isFrameElement( element ) ? contentOffsetOf( element ) : null;
		},
		setVariable,
		edits: () => edits.list().slice( 0, maxFrameEdits ),
		setEdits: ( { edits: saved } ) => replaceEdits( saved ),
		changes: async () => ( await ownChanges.list() ).slice( 0, maxFrameChanges ),
		revertChanges: ( { ids } ) => ownChanges.revert( ids ),
		scanTokens: async () => ( { label: frameLabel(), scan: await scan() } ),
		usageBoxes,
		watchBoxes: ( { ids } ) => boxWatch.watch( ids ),
		motionRows,
		motionTargets,
		motionScrub: ( { id, progress } ) => motion.scrub( id, progress ),
		recordingSummary: replica.summary,
		scanColors: ( { countsOpacity } ) => scanColors( isOwnHost, countsOpacity ),
		pageScan,
		explainStacking: explainNode,
		stackAt: stackHere,
		promote: promoteNode,
		hideNode,
		revealNode
	};

	const answer = async ( query: AnyFrameQuery ): Promise<unknown> => {
		const handler: ( query: AnyFrameQuery ) => unknown = handlers[query.kind] as (
			query: AnyFrameQuery
		) => unknown;
		return handler( query );
	};

	const runMotion = ( action: FrameMotionAction ) => {
		if ( action.kind === "step" ) motion.step( action.milliseconds );
		if ( action.kind === "scrubAll" ) motion.scrubAll( action.offset );
		if ( action.kind === "scrubEnd" ) motion.endScrub();
		if ( action.kind === "scrubReset" ) motion.resetScrub();
	};

	const run = ( command: FrameCommand ) => {
		if ( command.kind === "motion" ) {
			runMotion( command.action );
			return;
		}
		if ( command.kind === "replay" ) {
			replica.replay( command.action );
			return;
		}
		boxWatch.clear();
		edits.reset();
		showHiddenNodes();
		motion.endScrub();
		motion.releaseHeld();
		motion.resetScrub();
		void pins.clear();
	};

	const captureTokens = async () => ( lastScan ?? await scan() ).tokens;

	return {
		answer,
		run,
		captureTokens,
		watchScroll: boxWatch.watchScroll,
		stopWatching: boxWatch.clear,
		idOf: ( element: Element ) => reader.refOf( element ).id,
		elementOf: reader.elementOf
	};
};
