import { For, Show, createMemo, createSignal, onCleanup } from "solid-js";
import type { PageChange } from "../../../shared/changes";
import { codeChangeKinds, inOrder, seenOrderOf } from "../../../shared/changes";
import type { NodeRef } from "../../../shared/properties";
import type { TabConnection } from "../connection";
import { createPolled } from "../polled";
import { WindowOutline } from "../ui/chrome";
import { ConfirmButton } from "../ui/controls";

const pollMs = 400;
const hiddenForMs = 1500;

const ChangeRow = (
	props: {
		change: PageChange;
		onRevert: () => void;
		onPreview: ( node: NodeRef | null ) => void;
	}
) => (
	<div
		class="changeRow"
		data-change={ props.change.id }
		onPointerEnter={ () => props.onPreview( props.change.node ) }
		onPointerLeave={ () => props.onPreview( null ) }
	>
		<span class="changeText">
			<span
				class="changeLabel"
				classList={ { isCode: codeChangeKinds.includes( props.change.kind ) } }
			>
				{ props.change.label }
			</span>
			<span class="changeDetail">
				{ props.change.detail }
			</span>
			<Show when={ props.change.frame }>
				{ ( frame ) => (
					<span class="changeDetail changeFrame">
						{ ` in ${frame()}` }
					</span>
				) }
			</Show>
		</span>
		<button
			class="miniButton"
			aria-label={ `Revert ${props.change.label}` }
			onClick={ props.onRevert }
		>
			Revert
		</button>
	</div>
);

export const ChangesView = ( props: { connection: TabConnection } ) => {
	const { value, refreshSoon } = createPolled( props.connection.changes, pollMs );
	const [ hidden, setHidden ] = createSignal<ReadonlySet<string>>( new Set() );
	let previewed = false;

	const preview = ( node: NodeRef | null ) => {
		if ( !node && !previewed ) return;
		previewed = node !== null;
		props.connection.previewTree( node );
	};

	const live = () => value() ?? [];
	const visible = () => live().filter( ( { id } ) => !hidden().has( id ) );
	const order = createMemo( ( seen: string[] ) => seenOrderOf( visible(), seen ), [] );
	const rows = createMemo( () => inOrder( visible(), order() ) );
	const byId = createMemo( () => new Map( rows().map( ( change ) => [ change.id, change ] ) ) );
	const ids = createMemo( () => rows().map( ( { id } ) => id ) );

	const unhide = ( reverted: string[] ) =>
		setHidden( ( current ) =>
			new Set( [ ...current ].filter( ( id ) => !reverted.includes( id ) ) )
		);

	const revert = ( reverted: string[] ) => {
		preview( null );
		setHidden( ( current ) => new Set( [ ...current, ...reverted ] ) );
		props.connection.revertChanges( reverted );
		refreshSoon();
		setTimeout( () => unhide( reverted ), hiddenForMs );
	};

	onCleanup( () => preview( null ) );

	return (
		<div class="stack" aria-label="Changes">
			<section class="group" aria-label="Changes">
				<h3 class="groupTitle">
					Changes{" "}
					<Show when={ rows().length > 0 }>
						<span class="muted">
							{ rows().length }
						</span>
					</Show>
				</h3>
				<Show
					when={ rows().length > 0 }
					fallback={ 
						<p class="muted">
							No changes
						</p>
					 }
				>
					<div class="list changeList">
						<For each={ ids() }>
							{ ( id ) => (
								<Show when={ byId().get( id ) }>
									{ ( change ) => (
										<ChangeRow
											change={ change() }
											onRevert={ () => revert( [ id ] ) }
											onPreview={ preview }
										/>
									) }
								</Show>
							) }
						</For>
					</div>
					<div class="row changesFooter">
						<ConfirmButton
							class="textButton"
							label="Revert all"
							confirm="Revert every change?"
							yes="Yes, revert all"
							onConfirm={ () => revert( ids() ) }
						/>
					</div>
				</Show>
				<WindowOutline />
			</section>
		</div>
	);
};
