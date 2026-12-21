import type { Accessor } from "solid-js";
import { For, Show, createComputed, createEffect, createMemo, createSignal, createUniqueId, on, onCleanup, onMount, untrack } from "solid-js";
import { treeWindowSize } from "../../../../shared/frames/treeLists";
import type { ElementProperties, ElementTree, NodeRef, TreeList } from "../../../../shared/properties";
import { nodeKeyOf } from "../../../../shared/properties";
import type { TabConnection } from "../../connection";
import { TreeBranches, WindowOutline } from "../../ui/chrome";
import { SelectorText } from "../../ui/syntax";
import type { MoreRow, NodeRow, TreeRow } from "./treeRows";
import { indentOf, parentRowOf, pathKeysOf, rowsOf, withLevels, withList } from "./treeRows";

const contextRows = 2;

type RowPlace = { key: string; top: number };

type TreeStore = ReturnType<typeof createTreeStore>;

const createTreeStore = () => {
	const [ lists, setLists ] = createSignal<ReadonlyMap<string, TreeList>>( new Map() );
	const [ open, setOpen ] = createSignal<ReadonlySet<string>>( new Set() );
	let pageUrl: string | null = null;
	let shownKey: string | null = null;

	const forgetOtherPages = ( url: string | null ) => {
		if ( url === null || url === pageUrl ) return;
		if ( pageUrl !== null ) {
			setLists( new Map() );
			setOpen( new Set<string>() );
			shownKey = null;
		}
		pageUrl = url;
	};

	const showTree = ( tree: ElementTree ) => {
		setLists( ( known ) => withLevels( known, tree ) );
		const selectedKey = nodeKeyOf( tree.selected );
		if ( selectedKey === shownKey ) return;
		shownKey = selectedKey;
		setOpen( ( known ) => new Set( [ ...known, ...pathKeysOf( tree ) ] ) );
	};

	const addList = ( parent: NodeRef, list: TreeList ) =>
		setLists( ( known ) => withList( known, parent, list ) );

	const setOpenKey = ( key: string, isOpen: boolean ) =>
		setOpen( ( known ) => {
			const next = new Set( known );
			if ( isOpen ) next.add( key );
			else next.delete( key );
			return next;
		} );

	return { lists, open, forgetOtherPages, showTree, addList, setOpenKey };
};

const stores = new WeakMap<TabConnection, TreeStore>();

const treeStoreOf = ( connection: TabConnection ) => {
	const known = stores.get( connection );
	if ( known ) return known;
	const store = createTreeStore();
	stores.set( connection, store );
	return store;
};

const isSameKeys = ( first: readonly string[], second: readonly string[] ) =>
	first.length === second.length && first.every( ( key, index ) => key === second[index] );

const TreeLabel = ( props: { name: string; hint: string } ) => (
	<>
		<span class="treeName">
			<SelectorText selector={ props.name } />
		</span>
		<span class="treeHint">
			{ props.hint }
		</span>
	</>
);

type RowEvents = {
	tabStop: Accessor<string | null>;
	entering: Accessor<ReadonlySet<string>>;
	onHover: ( key: string | null, node: NodeRef | null ) => void;
	onFocus: ( key: string, node: NodeRef | null ) => void;
	onBlur: () => void;
};

const rowStyle = ( depth: number ) => ( { "--indent": `${indentOf( depth )}px` } );

const NodeRowView = (
	props: RowEvents & { row: NodeRow; onToggle: () => void; onSelect: () => void }
) => {
	const preview = () => props.row.isCurrent ? null : props.row.entry.node;
	return (
		<div
			class="treeItem"
			classList={ { isEntering: props.entering().has( props.row.key ) } }
			role="treeitem"
			tabIndex={ props.tabStop() === props.row.key ? 0 : -1 }
			aria-level={ props.row.depth + 1 }
			aria-current={ props.row.isCurrent }
			aria-expanded={ props.row.entry.childCount > 0 ? props.row.isOpen : undefined }
			data-key={ props.row.key }
			data-depth={ props.row.depth }
			data-branch={ props.row.hasChromeBranch ? "chrome" : undefined }
			style={ rowStyle( props.row.depth ) }
			title={ props.row.entry.name }
			onPointerEnter={ () => props.onHover( props.row.key, preview() ) }
			onPointerLeave={ () => props.onHover( null, null ) }
			onFocus={ () => props.onFocus( props.row.key, preview() ) }
			onBlur={ () => props.onBlur() }
			onClick={ ( event ) => {
				const hasChildren = props.row.entry.childCount > 0;
				if ( ( event.target as Element ).closest( ".treeToggle" ) ) {
					props.onToggle();
					return;
				}
				if ( props.row.isCurrent ) {
					if ( hasChildren ) props.onToggle();
					return;
				}
				if ( hasChildren && !props.row.isOpen ) props.onToggle();
				props.onSelect();
			} }
		>
			<Show when={ props.row.entry.childCount > 0 }>
				<span class="treeToggle" aria-hidden="true" />
			</Show>
			<TreeLabel name={ props.row.entry.name } hint={ props.row.entry.hint } />
		</div>
	);
};

const MoreRowView = ( props: RowEvents & { row: MoreRow; onLoad: () => void } ) => (
	<div
		class="treeItem treeMore"
		classList={ { isEntering: props.entering().has( props.row.key ) } }
		role="treeitem"
		tabIndex={ props.tabStop() === props.row.key ? 0 : -1 }
		aria-level={ props.row.depth + 1 }
		data-key={ props.row.key }
		data-depth={ props.row.depth }
		style={ rowStyle( props.row.depth ) }
		onPointerEnter={ () => props.onHover( props.row.key, null ) }
		onPointerLeave={ () => props.onHover( null, null ) }
		onFocus={ () => props.onFocus( props.row.key, null ) }
		onBlur={ () => props.onBlur() }
		onClick={ () => props.onLoad() }
	>
		+{ props.row.count } more
	</div>
);

export const TreeSection = ( props: { element: ElementProperties; connection: TabConnection } ) => {
	const store = treeStoreOf( props.connection );
	const titleId = createUniqueId();
	const [ hoveredKey, setHoveredKey ] = createSignal<string | null>( null );
	const [ focusKey, setFocusKey ] = createSignal<string | null>( null );
	const [ entering, setEntering ] = createSignal<ReadonlySet<string>>( new Set() );
	let scroller: HTMLDivElement | undefined;
	let list: HTMLDivElement | undefined;
	let clickedPlace: RowPlace | null = null;
	let revealedKey: string | null = null;

	createComputed( on( () => props.element.tree, ( tree ) => {
		store.forgetOtherPages( untrack( () => props.connection.status()?.url ?? null ) );
		store.showTree( tree );
		setEntering( new Set<string>() );
	} ) );

	const path = createMemo( () => pathKeysOf( props.element.tree ) );
	const rows = createMemo( (): TreeRow[] => {
		const root = props.element.tree.levels[0]?.parent;
		return root
			? rowsOf( { lists: store.lists(), open: store.open(), root, path: path() } )
			: [];
	} );
	const rowByKey = createMemo( () => new Map( rows().map( ( row ) => [ row.key, row ] ) ) );
	const keys = createMemo( () => rows().map( ( row ) => row.key ), [], { equals: isSameKeys } );
	const markedKey = () =>
		rows().find( ( row ) => row.kind === "node" && row.hasChromeBranch )?.key ?? null;
	const tabStop = () => {
		const focused = focusKey();
		if ( focused && rowByKey().has( focused ) ) return focused;
		return markedKey() ?? keys()[0] ?? null;
	};

	const rowElement = ( key: string ) =>
		list?.querySelector<HTMLElement>( `[data-key="${CSS.escape( key )}"]` ) ?? null;

	const topInScroller = ( element: HTMLElement ) =>
		scroller ? element.getBoundingClientRect().top - scroller.getBoundingClientRect().top : 0;

	const placeOf = ( key: string | null ): RowPlace | null => {
		const element = key ? rowElement( key ) : null;
		return key && element ? { key, top: topInScroller( element ) } : null;
	};

	const putBack = ( place: RowPlace | null ) => {
		const element = place ? rowElement( place.key ) : null;
		if ( !place || !element || !scroller ) return false;
		scroller.scrollTop += topInScroller( element ) - place.top;
		return true;
	};

	const updateFades = () => {
		if ( !scroller ) return;
		const { scrollTop, clientHeight, scrollHeight } = scroller;
		scroller.classList.toggle( "fadesTop", scrollTop > 0 );
		scroller.classList.toggle( "fadesBottom", scrollTop + clientHeight < scrollHeight - 1 );
	};

	const reveal = ( element: HTMLElement, context: number ) => {
		if ( !scroller ) return;
		const margin = element.offsetHeight * context;
		const top = topInScroller( element );
		const bottom = top + element.offsetHeight;
		if ( top < 0 ) scroller.scrollTop += top - margin;
		else if ( bottom > scroller.clientHeight ) {
			scroller.scrollTop += bottom - scroller.clientHeight + margin;
		}
		updateFades();
	};

	const revealSelection = () => {
		const marked = markedKey();
		const element = marked ? rowElement( marked ) : null;
		const clicked = clickedPlace?.key === marked ? clickedPlace : null;
		clickedPlace = null;
		const isKept = putBack( clicked ) || marked === revealedKey;
		revealedKey = marked;
		if ( element && !isKept ) reveal( element, contextRows );
		else updateFades();
	};

	createEffect( on( () => props.element.tree, () => queueMicrotask( revealSelection ) ) );
	onMount( () => {
		if ( !scroller || !list ) return;
		const resize = new ResizeObserver( updateFades );
		resize.observe( scroller );
		resize.observe( list );
		onCleanup( () => resize.disconnect() );
	} );
	onCleanup( () => props.connection.previewTree( null ) );

	const enteringAfter = ( change: () => void ) => {
		const before = new Set( keys() );
		change();
		setEntering( new Set( keys().filter( ( key ) => !before.has( key ) ) ) );
	};

	const expand = async ( row: NodeRow ) => {
		if ( !store.lists().has( row.key ) ) {
			const children = await props.connection.treeChildren(
				row.entry.node,
				0,
				treeWindowSize
			);
			if ( !children ) return;
			store.addList( row.entry.node, children );
		}
		enteringAfter( () => store.setOpenKey( row.key, true ) );
	};

	const collapse = ( row: NodeRow ) => store.setOpenKey( row.key, false );

	const toggle = ( row: NodeRow ) => void ( row.isOpen ? collapse( row ) : expand( row ) );

	const select = ( row: NodeRow ) => {
		if ( row.isCurrent ) return;
		clickedPlace = placeOf( row.key );
		props.connection.selectNode( row.entry.node );
	};

	const focusRow = ( key: string | undefined ) => {
		const element = key ? rowElement( key ) : null;
		if ( !key || !element ) return;
		setFocusKey( key );
		element.focus( { preventScroll: true } );
		reveal( element, 0 );
	};

	const loadMore = async ( row: MoreRow ) => {
		const children = await props.connection.treeChildren(
			row.parent,
			row.start,
			Math.min( treeWindowSize, row.count )
		);
		if ( !children ) return;
		const hadFocus = document.activeElement === rowElement( row.key );
		const loadedKeys = children.entries.map( ( entry ) => nodeKeyOf( entry.node ) );
		if ( row.keptKey === null ) {
			enteringAfter( () => store.addList( row.parent, children ) );
			if ( hadFocus ) focusRow( loadedKeys[0] );
			return;
		}
		const kept = placeOf( row.keptKey );
		store.addList( row.parent, children );
		putBack( kept );
		updateFades();
		if ( hadFocus ) focusRow( loadedKeys[loadedKeys.length - 1] );
	};

	const navigate = ( event: KeyboardEvent ) => {
		const all = rows();
		const index = all.findIndex( ( row ) => row.key === focusKey() );
		const row = all[index];
		if ( !row ) return;
		const keyAt = ( at: number ) => all[Math.max( 0, Math.min( all.length - 1, at ) )]?.key;
		const isOpenNode = row.kind === "node" && row.isOpen;
		const canOpen = row.kind === "node" && !row.isOpen && row.entry.childCount > 0;
		if ( event.key === "ArrowDown" ) focusRow( keyAt( index + 1 ) );
		else if ( event.key === "ArrowUp" ) focusRow( keyAt( index - 1 ) );
		else if ( event.key === "Home" ) focusRow( keyAt( 0 ) );
		else if ( event.key === "End" ) focusRow( keyAt( all.length - 1 ) );
		else if ( event.key === "ArrowRight" && canOpen ) void expand( row );
		else if ( event.key === "ArrowRight" && isOpenNode ) {
			if ( ( all[index + 1]?.depth ?? -1 ) > row.depth ) focusRow( keyAt( index + 1 ) );
		} else if ( event.key === "ArrowLeft" && isOpenNode ) collapse( row );
		else if ( event.key === "ArrowLeft" ) {
			const parent = parentRowOf( all, index );
			if ( parent >= 0 ) focusRow( keyAt( parent ) );
		} else if ( event.key === "Enter" || event.key === " " ) {
			if ( row.kind === "node" ) select( row );
			else void loadMore( row );
		} else return;
		event.preventDefault();
	};

	const onHover = ( key: string | null, node: NodeRef | null ) => {
		setHoveredKey( key );
		props.connection.previewTree( node );
	};
	const events: RowEvents = {
		tabStop,
		entering,
		onHover,
		onFocus: ( key, node ) => {
			setFocusKey( key );
			props.connection.previewTree( node );
		},
		onBlur: () => props.connection.previewTree( null )
	};

	const rowOf = ( key: string ) =>
		createMemo<TreeRow>(
			( last ) => rowByKey().get( key ) ?? last,
			untrack( () => rowByKey().get( key ) )!
		);

	return (
		<section class="group" aria-label="Tree">
			<h3 class="groupTitle" id={ titleId }>
				Tree
			</h3>
			<div ref={ scroller } class="treeScroll" onScroll={ updateFades }>
				<div
					ref={ list }
					class="tree"
					role="tree"
					aria-labelledby={ titleId }
					onKeyDown={ navigate }
				>
					<TreeBranches
						hovered={ keys().indexOf( hoveredKey() ?? "" ) }
						revision={ markedKey() }
					/>
					<For each={ keys() }>
						{ ( key ) => {
							const row = rowOf( key );
							const current = row();
							return current.kind === "node"
								? (
									<NodeRowView
										{ ...events }
										row={ row() as NodeRow }
										onToggle={ () => toggle( row() as NodeRow ) }
										onSelect={ () => select( row() as NodeRow ) }
									/>
								)
								: (
									<MoreRowView
										{ ...events }
										row={ row() as MoreRow }
										onLoad={ () => void loadMore( row() as MoreRow ) }
									/>
								);
						} }
					</For>
				</div>
			</div>
			<WindowOutline />
		</section>
	);
};
