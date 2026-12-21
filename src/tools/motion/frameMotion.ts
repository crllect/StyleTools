import { placedBounds } from "../../core/frames/affine";
import type { FrameClient } from "../../core/frames/frameClient";
import { askFrame, commandFrames, withTimeout } from "../../core/frames/frameClient";
import type { Rect } from "../../core/overlay/geometry";
import type { MotionTargets } from "../../shared/frames/frameQueries";
import type { KnownFrame } from "../../shared/frames/frameTrees";
import type { FrameMotionAction, MotionDetail, MotionRow } from "../../shared/motion/motion";
import type { NodeRef } from "../../shared/properties";

type FrameMotionOptions = {
	frames: FrameClient;
	selectedNode: () => NodeRef | null;
	onChange: () => void;
};

export type MarkedBox = { rect: Rect; label: string };

type Marked = MotionTargets & { frame: string; id: number };

const frameAnswerMs = 100;
const knownFramesMaxAgeMs = 2000;

const rowKey = ( token: string, within: number | null ) => `${token}:${within ?? "page"}`;

const createFrameMark = ( frames: FrameClient, prefix: string, onChange: () => void ) => {
	let marked: Marked | null = null;
	let watchedKeys: string[] = [];
	let request = 0;

	const unwatch = () => {
		watchedKeys.forEach( ( key ) => frames.geometry.watch( key, null ) );
		watchedKeys = [];
	};

	const watch = ( { frame, targets }: Marked ) => {
		watchedKeys = targets.map( ( _target, index ) => `${prefix}${index}` );
		targets.forEach( ( { id }, index ) =>
			frames.geometry.watch( `${prefix}${index}`, { frame, id } )
		);
	};

	const set = async ( frame: string | null, id: number | null ) => {
		const mine = ++request;
		unwatch();
		marked = null;
		onChange();
		if ( frame === null || id === null ) return;
		const answer = await askFrame<"motionTargets">( frame, { kind: "motionTargets", id } );
		if ( mine !== request || !answer ) return;
		marked = { ...answer, frame, id };
		watch( marked );
		onChange();
	};

	const boxes = (): MarkedBox[] => {
		const current = marked;
		if ( !current ) return [];
		return current.targets.flatMap( ( { id, label } ) => {
			const placed = frames.geometry.placedOf( { frame: current.frame, id } );
			return placed ? [ { rect: placedBounds( placed ), label } ] : [];
		} );
	};

	return {
		set,
		boxes,
		isSet: () => marked !== null,
		frame: () => marked?.frame ?? null,
		id: () => marked?.id ?? null,
		detail: (): MotionDetail | null => marked?.detail ?? null
	};
};

export const createFrameMotion = ( { frames, selectedNode, onChange }: FrameMotionOptions ) => {
	const answers = new Map<string, MotionRow[]>();
	let known: KnownFrame[] = [];
	let refreshedAt = Number.NEGATIVE_INFINITY;
	let isRefreshing = false;

	const refreshFrames = () => {
		if ( isRefreshing || performance.now() - refreshedAt < knownFramesMaxAgeMs ) return;
		isRefreshing = true;
		void frames
			.allFrames()
			.then( ( found ) => {
				known = found;
				const tokens = new Set( found.map( ( frame ) => frame.token ) );
				for ( const key of answers.keys() ) {
					if ( !tokens.has( key.slice( 0, key.lastIndexOf( ":" ) ) ) ) {
						answers.delete( key );
					}
				}
			} )
			.finally( () => {
				refreshedAt = performance.now();
				isRefreshing = false;
			} );
	};

	const labelOf = ( token: string ) =>
		known.find( ( frame ) => frame.token === token )?.label ?? "";

	const rowsIn = async ( token: string, within: number | null ): Promise<MotionRow[]> => {
		const key = rowKey( token, within );
		const answer = await withTimeout(
			askFrame<"motionRows">( token, { kind: "motionRows", within } ),
			frameAnswerMs
		);
		if ( answer ) answers.set( key, answer );
		const frame = { token, label: labelOf( token ) };
		return ( answer ?? answers.get( key ) ?? [] ).map( ( row ) => ( { ...row, frame } ) );
	};

	const rows = async ( scope: "page" | "selection" ) => {
		refreshFrames();
		if ( scope === "selection" ) {
			const node = selectedNode();
			return node?.frame ? rowsIn( node.frame, node.id ) : [];
		}
		const lists = await Promise.all( known.map( ( frame ) => rowsIn( frame.token, null ) ) );
		return lists.flat();
	};

	return {
		rows,
		selected: createFrameMark( frames, "motionSelected", onChange ),
		hovered: createFrameMark( frames, "motionHovered", onChange ),
		command: ( action: FrameMotionAction ) => commandFrames( { kind: "motion", action } ),
		scrub: ( frame: string, id: number, progress: number ) =>
			void askFrame<"motionScrub">( frame, { kind: "motionScrub", id, progress } )
	};
};
