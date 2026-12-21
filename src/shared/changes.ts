import type { NodeRef } from "./properties";
import { isTextList } from "./validate";

export const changeKinds = [
	"variable",
	"state",
	"colorScheme",
	"pageCss",
	"outline",
	"baseline",
	"vision",
	"tokenUsage",
	"measurements",
	"speed",
	"pause"
] as const;

export type ChangeKind = typeof changeKinds[number];

export type PageChange = {
	id: string;
	kind: ChangeKind;
	label: string;
	detail: string;
	node: NodeRef | null;
	frame: string | null;
};

export const codeChangeKinds: readonly ChangeKind[] = [ "variable", "state" ];

export const frameChangeId = ( token: string, id: string ) => `frame:${token}:${id}`;

export const inFrame = ( change: PageChange, token: string, label: string ): PageChange => ( {
	...change,
	id: frameChangeId( token, change.id ),
	frame: label
} );

export const maxRevertedChanges = 500;

export const isChangeIdList = ( value: unknown ): value is string[] =>
	isTextList( value, maxRevertedChanges );

export const valueChangeText = ( before: string, after: string ) =>
	before === "" ? `set to ${after}` : `${before} to ${after}`;

export const seenOrderOf = ( changes: PageChange[], seenBefore: string[] ) => {
	const ids = changes.map( ( { id } ) => id );
	const present = new Set( ids );
	const kept = seenBefore.filter( ( id ) => present.has( id ) );
	const known = new Set( kept );
	return [ ...kept, ...ids.filter( ( id ) => !known.has( id ) ) ];
};

export const inOrder = ( changes: PageChange[], order: string[] ) => {
	const position = new Map( order.map( ( id, index ) => [ id, index ] ) );
	return [ ...changes ].sort( ( first, second ) =>
		( position.get( first.id ) ?? order.length ) - ( position.get( second.id ) ?? order.length )
	);
};
