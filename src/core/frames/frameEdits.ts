import { maxFrameEdits } from "../../shared/frames/frameQueries";
import { frameAnchorOf } from "../../shared/frames/frameTrees";
import { isRecord } from "../../shared/persistenceProtocol";
import type { VariableEdit } from "../../shared/toolViews";
import { isVariableEdit } from "../../shared/toolViews";
import { isShortText } from "../../shared/validate";
import type { FrameClient } from "./frameClient";
import { askFrame } from "./frameClient";

export type SavedFrameEdits = { anchor: string; edits: VariableEdit[] };

const maxSavedFrames = 64;

const isSavedFrameEdits = ( value: unknown ): value is SavedFrameEdits =>
	isRecord( value )
	&& isShortText( value.anchor )
	&& Array.isArray( value.edits )
	&& value.edits.length <= maxFrameEdits
	&& value.edits.every( isVariableEdit );

const savedFrom = ( saved: unknown ) =>
	Array.isArray( saved ) ? saved.filter( isSavedFrameEdits ).slice( 0, maxSavedFrames ) : [];

export const createFrameEdits = ( frames: FrameClient, saved: unknown ) => {
	const editsByAnchor = new Map(
		savedFrom( saved ).map( ( { anchor, edits } ) => [ anchor, edits ] )
	);
	const settledTokens = new Set<string>();

	const record = async ( token: string ) => {
		const [ known, edits ] = await Promise.all( [
			frames.allFrames(),
			askFrame( token, { kind: "edits" } )
		] );
		const anchor = frameAnchorOf( known, token );
		if ( !anchor || !edits ) return;
		settledTokens.add( token );
		if ( edits.length > 0 ) editsByAnchor.set( anchor, edits );
		else editsByAnchor.delete( anchor );
	};

	const restore = async () => {
		if ( editsByAnchor.size === 0 ) return;
		const known = await frames.allFrames();
		await Promise.all(
			known.filter( ( { token } ) => !settledTokens.has( token ) ).map(
				async ( { token } ) => {
					const edits = editsByAnchor.get( frameAnchorOf( known, token ) ?? "" );
					if ( !edits ) return;
					settledTokens.add( token );
					await askFrame( token, { kind: "setEdits", edits } );
				}
			)
		);
	};

	const clear = () => {
		editsByAnchor.clear();
		settledTokens.clear();
	};

	const saveState = (): SavedFrameEdits[] =>
		[ ...editsByAnchor ].map( ( [ anchor, edits ] ) => ( { anchor, edits } ) );

	return { record, restore, clear, saveState };
};
