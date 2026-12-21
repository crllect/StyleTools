import { maxFrameDepth } from "../../../shared/frames/frames";
import type { ReplayState } from "../../../shared/motion/motion";
import type { FrameLink, FrameRecordingSnapshot, RecordingSnapshot, SavedAsset, SavedElement, SavedFrame, SavedMarker, SavedNode, SavedRecording } from "../../../shared/motion/recording";
import { bucketMarkers } from "./recordingTracks";

export type RecordingSources = {
	askFrame: ( token: string ) => Promise<FrameRecordingSnapshot | null>;
	fetchAssets: ( urls: string[] ) => Promise<SavedAsset[]>;
};

export type FollowAction = {
	seek: number | null;
	play: { direction: -1 | 0 | 1; speed: number } | null;
	isBeforeStart: boolean;
};

export type NodeAccess<Node> = {
	childrenOf: ( node: Node ) => ArrayLike<Node>;
	shadowOf: ( node: Node ) => Node | null;
};

const maxSavedFrames = 64;
const playingDriftMs = 30;
const pausedDriftMs = 0.01;

type Collection = { sources: RecordingSources; asked: Set<string> };

const framesOf = async (
	links: FrameLink[],
	collection: Collection,
	depth: number
): Promise<SavedFrame[]> => {
	const fresh = links.filter( ( { token } ) => !collection.asked.has( token ) ).slice(
		0,
		Math.max( maxSavedFrames - collection.asked.size, 0 )
	);
	fresh.forEach( ( { token } ) => collection.asked.add( token ) );
	const frames = await Promise.all( fresh.map( async ( { target, token } ) => {
		const snapshot = await collection.sources.askFrame( token );
		return snapshot
			? [ {
				target,
				offset: snapshot.offset,
				recording: await completed( snapshot, collection, depth )
			} ]
			: [];
	} ) );
	return frames.flat();
};

const completed = async (
	{ recording, links, assetUrls }: RecordingSnapshot,
	collection: Collection,
	depth: number
): Promise<SavedRecording> => {
	const [ assets, frames ] = await Promise.all( [
		collection.sources.fetchAssets( assetUrls ),
		depth < maxFrameDepth ? framesOf( links, collection, depth + 1 ) : Promise.resolve( [] )
	] );
	return { ...recording, assets, frames };
};

export const completeRecording = ( snapshot: RecordingSnapshot, sources: RecordingSources ) =>
	completed( snapshot, { sources, asked: new Set() }, 0 );

const followedDirection = ( direction: -1 | 0 | 1, wanted: number, duration: number ) => {
	if ( direction > 0 ) return wanted >= 0 && wanted < duration ? direction : 0;
	if ( direction < 0 ) return wanted > 0 && wanted <= duration ? direction : 0;
	return 0;
};

export const followAction = (
	parent: ReplayState,
	child: ReplayState,
	offset: number
): FollowAction => {
	const wanted = parent.position - offset;
	const target = Math.min( Math.max( wanted, 0 ), child.duration );
	const direction = followedDirection( parent.direction, wanted, child.duration );
	const needsPlay = direction !== child.direction
		|| ( direction !== 0 && parent.speed !== child.speed );
	const drift = Math.abs( child.position - target );
	const tolerance = direction === 0 ? pausedDriftMs : playingDriftMs;
	return {
		seek: needsPlay || drift > tolerance ? target : null,
		play: needsPlay ? { direction, speed: parent.speed } : null,
		isBeforeStart: wanted < 0
	};
};

export const pairedNodes = <Node>(
	saved: SavedElement,
	root: Node,
	wanted: ReadonlySet<number>,
	{ childrenOf, shadowOf }: NodeAccess<Node>
) => {
	const found = new Map<number, Node>();
	const pairChildren = ( savedChildren: SavedNode[], children: ArrayLike<Node> ) =>
		savedChildren.forEach( ( child, index ) => {
			const node = children[index];
			if ( node !== undefined ) pair( child, node );
		} );
	const pair = ( savedNode: SavedNode, node: Node ) => {
		if ( found.size === wanted.size || savedNode.kind !== "element" ) return;
		if ( wanted.has( savedNode.id ) ) found.set( savedNode.id, node );
		pairChildren( savedNode.children, childrenOf( node ) );
		const shadow = savedNode.shadow ? shadowOf( node ) : null;
		if ( savedNode.shadow && shadow !== null ) {
			pairChildren( savedNode.shadow.children, childrenOf( shadow ) );
		}
	};
	if ( wanted.size > 0 ) pair( saved, root );
	return found;
};

const shiftedMarkers = ( frames: SavedFrame[], offset: number ): SavedMarker[] =>
	frames.flatMap( ( frame ) => {
		const shift = offset + frame.offset;
		return [
			...frame.recording.markers.map( ( marker ) => ( {
				...marker,
				time: marker.time + shift
			} ) ),
			...shiftedMarkers( frame.recording.frames, shift )
		];
	} );

const frameChangesOf = ( frames: SavedFrame[] ): number =>
	frames.reduce(
		( sum, frame ) =>
			sum + frame.recording.changes.length + frameChangesOf( frame.recording.frames ),
		0
	);

export type FrameFacts = { changes: number; markers: SavedMarker[] };

const byTime = ( first: SavedMarker, second: SavedMarker ) => first.time - second.time;

export const frameFactsOf = ( saved: SavedRecording ): FrameFacts => {
	const markers = shiftedMarkers( saved.frames, 0 )
		.filter( ( marker ) => marker.time >= 0 && marker.time <= saved.duration )
		.sort( byTime );
	return {
		changes: frameChangesOf( saved.frames ),
		markers: bucketMarkers( markers, saved.duration )
	};
};

export const withFrameFacts = ( state: ReplayState, facts: FrameFacts ): ReplayState =>
	facts.changes === 0 && facts.markers.length === 0 ? state : {
		...state,
		changes: state.changes + facts.changes,
		markers: [ ...state.markers, ...facts.markers ].sort( byTime )
	};

export const unreadableSheetsOf = ( saved: SavedRecording ): number =>
	saved.frames.reduce(
		( sum, frame ) => sum + unreadableSheetsOf( frame.recording ),
		saved.unreadableSheets.length
	);
