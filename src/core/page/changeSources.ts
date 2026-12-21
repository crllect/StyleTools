import type { ChangeKind, PageChange } from "../../shared/changes";

export type RevertibleChange = { change: PageChange; revert: () => unknown };

export type ChangeSource = () => RevertibleChange[] | Promise<RevertibleChange[]>;

export const pageWideChange = ( kind: ChangeKind, label: string, detail: string ): PageChange => ( {
	id: kind,
	kind,
	label,
	detail,
	node: null,
	frame: null
} );

export const changeIf = (
	isChanged: boolean,
	change: () => PageChange,
	revert: () => void
): RevertibleChange[] => isChanged ? [ { change: change(), revert } ] : [];

export const createRevertBatches = (
	run: ( key: string, ids: string[] ) => Promise<unknown>
) => {
	const pending = new Map<string, { ids: string[]; done: Promise<unknown> }>();

	const open = ( key: string ) => {
		const ids: string[] = [];
		const done = Promise.resolve().then( () => {
			pending.delete( key );
			return run( key, ids );
		} );
		const batch = { ids, done };
		pending.set( key, batch );
		return batch;
	};

	return ( key: string, id: string ) => {
		const batch = pending.get( key ) ?? open( key );
		batch.ids.push( id );
		return batch.done;
	};
};

export const createChanges = ( sources: ChangeSource[] ) => {
	const entries = async () =>
		( await Promise.all( sources.map( ( source ) => source() ) ) ).flat();

	const list = async () => ( await entries() ).map( ( { change } ) => change );

	const revert = async ( ids: string[] ) => {
		const wanted = new Set( ids );
		const reverted = ( await entries() ).filter( ( { change } ) => wanted.has( change.id ) );
		await Promise.all( reverted.map( ( entry ) => entry.revert() ) );
		return reverted.length;
	};

	return { list, revert };
};
