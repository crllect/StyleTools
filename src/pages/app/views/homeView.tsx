import { For, Show, createSignal } from "solid-js";
import { Portal } from "solid-js/web";
import { lengthUnits } from "../../../core/elements/units";
import { pointerTools, toolLabels } from "../../../shared/layer";
import type { TabOverflow } from "../../../shared/preferences";
import { colorFormats, tabOverflows } from "../../../shared/preferences";
import { sendRequest } from "../../../shared/protocol";
import { shortcuts, toolHints } from "../../../shared/shortcuts";
import type { TabConnection } from "../connection";
import { saveScreen, sourceOfTab } from "../librarySaves";
import type { PreferenceStore } from "../preferences";
import { WindowOutline } from "../ui/chrome";
import { ScrollLinesCheck } from "../ui/codeLines";
import { Check, Control, Segmented, Settings } from "../ui/controls";
import { Icon } from "../ui/icon";

const openExtensionPage = ( path: string ) =>
	void chrome.tabs.create( { url: `chrome://extensions/${path}` } );

const overflowLabels: Record<TabOverflow, string> = { scroll: "Scroll", menu: "Menu" };

const KeyList = ( props: { rows: readonly (readonly [ string, string ])[]; label?: string } ) => (
	<dl
		class="shortcuts"
		aria-label={ props.label }
	>
		<For each={ props.rows }>
			{ ( [ keys, action ] ) => (
				<>
					<dt>
						<kbd>
							{ keys }
						</kbd>
					</dt>
					<dd>
						{ action }
					</dd>
				</>
			) }
		</For>
	</dl>
);

type Tabs<View extends string> = {
	order: () => View[];
	move: ( view: View, to: number ) => void;
	reset: () => Promise<void>;
};

const ghost = "ghost";

type Drag<View> = {
	view: View;
	pointerY: number;
	grabOffset: number;
	left: number;
	width: number;
	listTop: number;
};

const TabOrderWindow = <View extends string>( props: { tabs: Tabs<View> } ) => {
	const [ drag, setDrag ] = createSignal<Drag<View> | null>( null );
	let list: HTMLOListElement | undefined;

	const rowHeight = () =>
		list?.querySelector( ".orderRow" )?.getBoundingClientRect().height ?? 32;

	const landingIndex = ( current: Drag<View> ) => {
		const index = Math.round(
			( current.pointerY - current.grabOffset - current.listTop ) / rowHeight()
		);
		return Math.max( 0, Math.min( props.tabs.order().length - 1, index ) );
	};

	const rows = () => {
		const current = drag();
		if ( !current ) return props.tabs.order();
		const rest = props.tabs.order().filter( ( view ) => view !== current.view );
		const index = landingIndex( current );
		return [ ...rest.slice( 0, index ), ghost, ...rest.slice( index ) ];
	};

	const start = ( event: PointerEvent, view: View ) => {
		if ( event.button !== 0 || !( event.currentTarget instanceof HTMLElement ) || !list ) {
			return;
		}
		event.preventDefault();
		const row = event.currentTarget.getBoundingClientRect();
		setDrag( () => ( {
			view,
			pointerY: event.clientY,
			grabOffset: event.clientY - row.top,
			left: row.left,
			width: row.width,
			listTop: list?.getBoundingClientRect().top ?? 0
		} ) );
		const move = ( moveEvent: PointerEvent ) =>
			setDrag( ( previous ) => previous && { ...previous, pointerY: moveEvent.clientY } );
		const finish = () => {
			const current = drag();
			if ( current ) props.tabs.move( current.view, landingIndex( current ) );
			setDrag( null );
			window.removeEventListener( "pointermove", move );
			window.removeEventListener( "pointerup", finish );
			window.removeEventListener( "pointercancel", finish );
		};
		window.addEventListener( "pointermove", move );
		window.addEventListener( "pointerup", finish );
		window.addEventListener( "pointercancel", finish );
	};

	const moveWithKeys = ( event: KeyboardEvent, view: View ) => {
		const step = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
		if ( !event.altKey || step === 0 ) return;
		event.preventDefault();
		props.tabs.move( view, props.tabs.order().indexOf( view ) + step );
		queueMicrotask( () =>
			list?.querySelector<HTMLElement>( `[data-view="${view}"]` )?.focus()
		);
	};

	return (
		<section class="group" aria-label="Tab order">
			<div class="groupHeader">
				<h3 class="groupTitle">
					Tab order
				</h3>
				<button class="textButton" onClick={ () => void props.tabs.reset() }>
					Reset
				</button>
			</div>
			<ol ref={ list } class="orderList">
				<For each={ rows() }>
					{ ( view ) => (
						<Show
							when={ view !== ghost ? ( view as View ) : null }
							fallback={ <li class="orderRow ghost" aria-hidden="true" /> }
						>
							{ ( tab ) => (
								<li
									class="orderRow"
									tabIndex={ 0 }
									data-view={ tab() }
									aria-label={ `${tab()}, position ${
										props.tabs.order().indexOf( tab() ) + 1
									}. Alt and arrow keys move it` }
									onPointerDown={ ( event ) => start( event, tab() ) }
									onKeyDown={ ( event ) => moveWithKeys( event, tab() ) }
								>
									<Icon name="grip" />
									<span class="orderName">
										{ tab() }
									</span>
								</li>
							) }
						</Show>
					) }
				</For>
			</ol>
			<Show when={ drag() }>
				{ ( current ) => (
					<Portal>
						<div
							class="orderRow floating"
							aria-hidden="true"
							style={ {
								left: `${current().left}px`,
								top: `${current().pointerY - current().grabOffset}px`,
								width: `${current().width}px`
							} }
						>
							<Icon name="grip" />
							<span class="orderName">
								{ current().view }
							</span>
						</div>
					</Portal>
				) }
			</Show>
			<WindowOutline />
		</section>
	);
};

const noteMs = 1500;

const PageActions = ( props: { connection: TabConnection } ) => {
	const [ note, setNote ] = createSignal( "" );
	const flash = ( text: string ) => {
		setNote( text );
		setTimeout( () => setNote( "" ), noteMs );
	};
	const saveCurrentScreen = async () => {
		const tabId = props.connection.tabId;
		flash( "Saving screen" );
		const saved = await saveScreen( tabId, await sourceOfTab( tabId ) );
		flash( saved ? "Saved to Library" : "Couldn't save" );
		if ( saved ) {
			await chrome.tabs.create( {
				url: chrome.runtime.getURL( `gallery/gallery.html#entry/${saved.id}` )
			} );
		}
	};
	return (
		<Settings title="This page">
			<Control label="Reload">
				<Check
					label="Keep on reload"
					checked={ props.connection.status()?.keepsChanges ?? false }
					onChange={ ( keeps ) => props.connection.keepOnReload( keeps ) }
				/>
			</Control>
			<Control label="Actions">
				<button class="miniButton" onClick={ () => void saveCurrentScreen() }>
					Save screen
				</button>
				<button
					class="miniButton"
					onClick={ () => {
						props.connection.reset();
						flash( "Reset" );
					} }
				>
					Reset
				</button>
				<span class="muted" aria-live="polite">
					{ note() }
				</span>
			</Control>
		</Settings>
	);
};

export const HomeView = <View extends string>(
	props: { connection: TabConnection; store: PreferenceStore; tabs: Tabs<View> }
) => {
	return (
		<div class="stack" aria-label="Home">
			<Show when={ props.connection.status()?.layerActive }>
				<PageActions connection={ props.connection } />
			</Show>
			<Settings title="Panel">
				<Control label="Tools">
					<Check
						label="Link rail tools and tabs"
						checked={ props.store.preferences().linkToolsAndViews }
						onChange={ ( linked ) => props.store.set( "linkToolsAndViews", linked ) }
					/>
				</Control>
				<Control label="Code">
					<ScrollLinesCheck store={ props.store } />
				</Control>
				<Control label="Keys">
					<Check
						label="Page shortcuts"
						checked={ props.store.preferences().pageShortcuts }
						onChange={ ( enabled ) => props.store.set( "pageShortcuts", enabled ) }
					/>
				</Control>
				<Control label="More tabs">
					<Segmented
						ariaLabel="When tabs don't fit"
						options={ tabOverflows }
						value={ props.store.preferences().tabOverflow }
						label={ ( overflow ) => overflowLabels[overflow] }
						onPick={ ( overflow ) => props.store.set( "tabOverflow", overflow ) }
					/>
				</Control>
				<Control label="Open">
					<button
						class="miniButton"
						onClick={ () => void sendRequest( { type: "openLibrary" } ) }
					>
						Library
					</button>
					<button
						class="miniButton"
						onClick={ () => openExtensionPage( `?id=${chrome.runtime.id}` ) }
					>
						Extension settings
					</button>
				</Control>
			</Settings>
			<Settings title="Defaults">
				<Control label="Units">
					<Segmented
						ariaLabel="Default unit"
						options={ lengthUnits }
						value={ props.store.preferences().lengthUnit }
						label={ ( unit ) => unit }
						onPick={ ( unit ) => props.store.set( "lengthUnit", unit ) }
					/>
				</Control>
				<Control label="Colors">
					<Segmented
						ariaLabel="Default color format"
						options={ colorFormats }
						value={ props.store.preferences().colorFormat }
						label={ ( format ) => format }
						title={ () => "Saved as the default for every page" }
						onPick={ ( format ) => props.store.set( "colorFormat", format ) }
					/>
				</Control>
			</Settings>
			<TabOrderWindow tabs={ props.tabs } />
			<section class="group" aria-label="Shortcuts">
				<h3 class="groupTitle">
					Shortcuts
				</h3>
				<KeyList rows={ shortcuts } />
				<WindowOutline />
			</section>
			<section class="group" aria-label="Hints">
				<h3 class="groupTitle">
					Hints
				</h3>
				<div class="hintGrid">
					<For each={ pointerTools }>
						{ ( tool ) => (
							<>
								<h4 class="hintTool">
									{ toolLabels[tool] }
								</h4>
								<KeyList
									rows={ toolHints[tool] }
									label={ `${toolLabels[tool]} hints` }
								/>
							</>
						) }
					</For>
				</div>
				<WindowOutline />
			</section>
		</div>
	);
};
