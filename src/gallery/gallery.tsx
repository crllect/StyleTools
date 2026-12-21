import type { JSX } from "solid-js";
import { For, Match, Show, Switch, createEffect, createMemo, createResource, createSignal, on, onCleanup, onMount, untrack } from "solid-js";
import { render } from "solid-js/web";
import { copyText } from "../core/input/clipboard";
import { onLibraryChange } from "../library/changes";
import type { Category, EntryContent, LibraryEntry } from "../library/model";
import { categories, displayEntryName, displayTitleOf, standaloneDocument } from "../library/model";
import { deleteEntry, deleteSite, listEntries, listSiteEntries, readEntries, readEntry, readPageDocument, renameEntry } from "../library/store";
import type { PreferenceStore } from "../pages/app/preferences";
import { createPreferences } from "../pages/app/preferences";
import { TabFrame, WindowOutline } from "../pages/app/ui/chrome";
import { ScrollLinesCheck, followCodeLines } from "../pages/app/ui/codeLines";
import { Check, ConfirmButton, Control, Segmented, Settings } from "../pages/app/ui/controls";
import { CssCode, MarkupCode } from "../pages/app/ui/syntax";
import { ViewTabs } from "../pages/app/ui/viewTabs";
import { ComponentWindows, InteractiveFrame, optimized } from "../pages/app/views/componentParts";
import type { ComponentCapture } from "../shared/capture/components";
import { captureVersionOf, hasScript, interactiveDocumentOf, liveCssOf, liveDocumentOf, liveStyleId, liveWidthOf, oneFileOf } from "../shared/capture/components";
import type { UsedColor } from "./colors";
import { colorsUsedBy, hexOf, rgbaOf, solidBackdropOf, withAlpha } from "./colors";
import { CopyImage } from "./copyImage";
import { ExportActions } from "./exports";
import { slugOf } from "./fileNames";
import { CompareView, SiteHistory } from "./pageCompare";
import { PageWindows, downloadFile } from "./pageEntry";
import { lazyPreviewOf, previewOf } from "./preview";
import { RecordingWindows } from "./recordingView";
import { specOf } from "./spec";

type View =
	| { kind: "grid" }
	| { kind: "entry"; id: string }
	| { kind: "compare"; before: string; after: string }
	| { kind: "project"; site: string }
	| { kind: "spec"; site: string };

type Kind = Category | "All";

const allTab = "All";
const copiedMs = 900;

const keptViews = 8;

const currentKey = () => location.hash.slice( 1 );

const viewOf = ( key: string ): View => {
	const [ kind, id, other ] = key.split( "/" );
	if ( kind === "entry" && id ) return { kind: "entry", id };
	if ( kind === "compare" && id && other ) return { kind: "compare", before: id, after: other };
	if ( kind === "project" && id ) return { kind: "project", site: decodeURIComponent( id ) };
	if ( kind === "spec" && id ) return { kind: "spec", site: decodeURIComponent( id ) };
	return { kind: "grid" };
};

const hostOf = ( url: string ) => ( URL.canParse( url ) ? new URL( url ).hostname : url );

const dateText = ( savedAt: number ) =>
	new Date( savedAt ).toLocaleString( undefined, { dateStyle: "medium", timeStyle: "short" } );

const CopyButton = ( props: { label: string; text: () => string | Promise<string> } ) => {
	const [ copied, setCopied ] = createSignal( false );
	const copy = async () => {
		await copyText( await props.text() );
		setCopied( true );
		setTimeout( () => setCopied( false ), copiedMs );
	};
	return (
		<button class="textButton" onClick={ () => void copy() }>
			{ copied() ? "Copied" : props.label }
		</button>
	);
};

const SourceLink = ( props: { entry: Pick<LibraryEntry, "sourceUrl" | "sourceTitle"> } ) => {
	const title = () => displayTitleOf( props.entry.sourceTitle );
	return (
		<a
			class="source"
			href={ props.entry.sourceUrl }
			target="_blank"
			rel="noreferrer"
			title={ title() || props.entry.sourceUrl }
		>
			{ hostOf( props.entry.sourceUrl ) }
			{ title() ? ` - ${title()}` : "" }
		</a>
	);
};

const oneFileText = ( content: EntryContent ) => {
	const shown = content.component ? captureVersionOf( content.component, optimized() ) : null;
	return shown && hasScript( shown ) ? oneFileOf( shown ) : standaloneDocument( content );
};

const emptyContent: EntryContent = {
	html: "",
	css: "",
	component: null,
	screen: null,
	tokens: null,
	recording: null,
	page: null
};

const EntryActions = ( props: { entry: LibraryEntry; onChange: () => void; opens?: boolean } ) => {
	const rename = async () => {
		const name = prompt( "Name", props.entry.name )?.trim();
		if ( !name ) return;
		await renameEntry( props.entry, name );
		props.onChange();
	};
	const remove = async () => {
		await deleteEntry( props.entry );
		if ( viewOf( currentKey() ).kind !== "grid" ) location.hash = "";
		props.onChange();
	};
	const content = async () => await readEntry( props.entry ) ?? emptyContent;
	const isPage = () => props.entry.kind === "page";
	const downloadHtml = async () => {
		const { page } = await content();
		const html = page ? await readPageDocument( props.entry, page ) : null;
		if ( html !== null ) {
			downloadFile(
				`${slugOf( props.entry.name )}.html`,
				new Blob( [ html ], { type: "text/html" } )
			);
		}
	};
	return (
		<div class="actions">
			<Show when={ props.opens }>
				<button
					class="textButton"
					onClick={ () => location.hash = `entry/${props.entry.id}` }
				>
					Open
				</button>
			</Show>
			<Show when={ isPage() }>
				<button class="textButton" onClick={ () => void downloadHtml() }>
					Download HTML
				</button>
			</Show>
			<Show when={ props.entry.hasHtml && !isPage() }>
				<CopyButton label="Copy HTML" text={ async () => ( await content() ).html } />
			</Show>
			<Show when={ props.entry.hasCss && !isPage() }>
				<CopyButton label="Copy CSS" text={ async () => ( await content() ).css } />
			</Show>
			<Show when={ props.entry.kind !== "recording" && !isPage() }>
				<CopyButton
					label="Copy as one file"
					text={ async () => oneFileText( await content() ) }
				/>
			</Show>
			<button class="textButton" onClick={ () => void rename() }>
				Rename
			</button>
			<ConfirmButton
				class="textButton"
				label="Delete"
				confirm="Delete this save? This can't be undone."
				yes="Yes, delete"
				onConfirm={ () => void remove() }
			/>
		</div>
	);
};

const ItemWindow = ( props: { entry: LibraryEntry; onChange: () => void } ) => {
	const preview = lazyPreviewOf( props.entry );
	preview.addEventListener( "click", () => location.hash = `entry/${props.entry.id}` );
	return (
		<section
			class="group libraryItem"
			aria-label={ displayEntryName( props.entry.name ) }
			data-id={ props.entry.id }
		>
			<div class="groupHeader">
				<h3 class="groupTitle" title={ displayEntryName( props.entry.name ) }>
					{ displayEntryName( props.entry.name ) }
				</h3>
				<span class="tag">
					{ props.entry.category }
				</span>
			</div>
			{ preview }
			<div class="meta">
				<SourceLink entry={ props.entry } />
				<span class="date">
					{ dateText( props.entry.savedAt ) }
				</span>
			</div>
			<EntryActions entry={ props.entry } onChange={ props.onChange } opens />
			<WindowOutline />
		</section>
	);
};

const ItemGrid = ( props: { entries: LibraryEntry[]; onChange: () => void } ) => (
	<div class="libraryGrid">
		<For each={ props.entries }>
			{ ( entry ) => <ItemWindow entry={ entry } onChange={ props.onChange } /> }
		</For>
	</div>
);

const GridView = ( props: { entries: LibraryEntry[]; onChange: () => void } ) => {
	const [ search, setSearch ] = createSignal( "" );
	const [ kind, setKind ] = createSignal<Kind>( "All" );
	const counts = createMemo( () => {
		const found = new Map<Category, number>();
		for ( const entry of props.entries ) {
			found.set( entry.category, ( found.get( entry.category ) ?? 0 ) + 1 );
		}
		return found;
	} );
	const kinds = createMemo( (): Kind[] => [
		"All",
		...categories.filter( ( category ) => counts().has( category ) )
	] );
	const shown = () =>
		props.entries.filter( ( entry ) =>
			( kind() === "All" || entry.category === kind() )
			&& `${entry.name} ${entry.sourceUrl} ${entry.sourceTitle} ${entry.category}`
				.toLowerCase()
				.includes( search().toLowerCase() )
		);
	const kindLabel = ( option: Kind ) =>
		`${option} ${option === "All" ? props.entries.length : counts().get( option ) ?? 0}`;
	return (
		<>
			<Settings title="Saves">
				<Control label="Search">
					<input
						class="input search"
						type="search"
						placeholder="Name or Site"
						aria-label="Search"
						value={ search() }
						onInput={ ( event ) => setSearch( event.currentTarget.value ) }
					/>
				</Control>
				<Control label="Kind">
					<Segmented
						ariaLabel="Kind"
						options={ kinds() }
						value={ kind() }
						label={ kindLabel }
						onPick={ setKind }
					/>
				</Control>
			</Settings>
			<Show
				when={ shown().length > 0 }
				fallback={ 
					<p class="muted empty">
						{ props.entries.length === 0
							? "Nothing saved yet. Capture a component (C on any page), save the page's tokens, or save a screen from DevTools."
							: "Nothing matches." }
					</p>
				 }
			>
				<ItemGrid entries={ shown() } onChange={ props.onChange } />
			</Show>
		</>
	);
};

const ProjectView = ( props: { site: string; entries: LibraryEntry[]; onChange: () => void } ) => {
	const inSite = () => props.entries.filter( ( entry ) => entry.host === props.site );
	const pages = () => inSite().filter( ( entry ) => entry.kind === "page" );
	const removeSite = async () => {
		await deleteSite( props.site );
		location.hash = "";
		props.onChange();
	};
	return (
		<>
			<Settings title={ props.site }>
				<ExportActions site={ props.site } entries={ inSite() }>
					<ConfirmButton
						class="textButton"
						label="Delete site"
						confirm="Delete every save from this site? This can't be undone."
						yes="Yes, delete"
						onConfirm={ () => void removeSite() }
					/>
				</ExportActions>
			</Settings>
			<Show when={ pages().length > 0 }>
				<SiteHistory pages={ pages() } />
			</Show>
			<For
				each={ categories.filter( ( category ) =>
					inSite().some( ( entry ) => entry.category === category )
				) }
			>
				{ ( category ) => {
					const inCategory = () =>
						inSite().filter( ( entry ) => entry.category === category );
					return (
						<section class="projectSection" aria-label={ category }>
							<h2>
								{ category } { inCategory().length }
							</h2>
							<ItemGrid entries={ inCategory() } onChange={ props.onChange } />
						</section>
					);
				} }
			</For>
		</>
	);
};

const InfoWindow = ( props: { entry: LibraryEntry; onChange: () => void } ) => (
	<section class="group" aria-label="Save">
		<div class="groupHeader">
			<h3
				class="groupTitle"
				title={ displayEntryName(
					props
						.entry
						.name
				) }
			>
				{ displayEntryName(
					props
						.entry
						.name
				) }
			</h3>
			<span class="tag">
				{ props
					.entry
					.category }
			</span>
		</div>
		<div class="meta">
			<SourceLink
				entry={ props
					.entry }
			/>
			<span class="date">
				{ dateText(
					props
						.entry
						.savedAt
				) }
			</span>
		</div>
		<EntryActions
			entry={ props
				.entry }
			onChange={ props
				.onChange }
		/>
		<WindowOutline />
	</section>
);

const ColorEdit = (
	props: { color: UsedColor; value: string | undefined; onPick: ( value: string ) => void }
) => {
	const current = () => rgbaOf( props.value ?? props.color.value ) ?? props.color.rgba;
	return (
		<label class="colorEdit" title={ props.color.value }>
			<input
				type="color"
				value={ hexOf( current() ) }
				onInput={ ( event ) =>
					props.onPick( withAlpha( event.currentTarget.value, props.color.rgba.alpha ) ) }
			/>
			<code>
				{ props.color.name }
			</code>
		</label>
	);
};

const LiveWindow = ( props: { component: ComponentCapture } ) => {
	const capture = () => captureVersionOf( props.component, optimized() );
	const [ isSolid, setSolid ] = createSignal( false );
	const [ solidColor, setSolidColor ] = createSignal( "#ffffff" );
	const [ colors, setColors ] = createSignal<ReadonlyMap<string, string>>( new Map() );
	const used = createMemo( () => colorsUsedBy( capture() ) );
	void solidBackdropOf( capture() ).then( setSolidColor );
	const pick = ( name: string, value: string ) =>
		setColors( ( previous ) => new Map( previous ).set( name, value ) );
	let stage: HTMLDivElement | undefined;
	let frame: HTMLIFrameElement | undefined;
	const fitFrame = () => {
		if ( !stage || !frame || stage.clientWidth === 0 ) return;
		const needed = liveWidthOf( capture() );
		const scale = Math.min( 1, stage.clientWidth / needed );
		frame.style.width = `${stage.clientWidth / scale}px`;
		frame.style.height = `${stage.clientHeight / scale}px`;
		frame.style.transform = scale < 1 ? `scale(${scale})` : "";
	};
	onMount( () => {
		const observer = new ResizeObserver( fitFrame );
		if ( stage ) observer.observe( stage );
		onCleanup( () => observer.disconnect() );
	} );
	const liveDocument = () =>
		liveDocumentOf( capture(), {
			solidColor: isSolid() ? solidColor() : null,
			colors: untrack( colors )
		} );
	const scriptedPreview = createMemo( () =>
		interactiveDocumentOf( capture(), {
			solidColor: isSolid() ? solidColor() : null,
			colors: colors()
		} )
	);
	const holdFrame = ( element: HTMLIFrameElement ) => {
		frame = element;
		queueMicrotask( fitFrame );
	};
	const applyColors = () => {
		const style = frame?.contentDocument?.getElementById( liveStyleId );
		if ( style ) style.textContent = liveCssOf( capture(), colors() );
	};
	createEffect( on( colors, applyColors, { defer: true } ) );
	return (
		<section class="group livePreview" aria-label="Live">
			<h3 class="groupTitle">
				Live
			</h3>
			<Control label="Background">
				<Check
					label="Rasterized page background"
					checked={ !isSolid() }
					onChange={ ( rasterized ) => setSolid( !rasterized ) }
				/>
				<Show when={ isSolid() }>
					<label class="solidPick">
						<input
							class="colorInput"
							type="color"
							aria-label="Background color"
							value={ solidColor() }
							onInput={ ( event ) => setSolidColor( event.currentTarget.value ) }
						/>
						<code>
							{ solidColor() }
						</code>
					</label>
				</Show>
			</Control>
			<div ref={ stage } class="liveStage">
				<Show
					when={ hasScript( capture() ) }
					fallback={ 
						<iframe
							ref={ holdFrame }
							class="liveFrame"
							sandbox="allow-same-origin"
							onLoad={ applyColors }
							title={ `${capture().name}, live` }
							srcdoc={ liveDocument() }
						/>
					 }
				>
					<InteractiveFrame
						preview={ scriptedPreview() }
						title={ `${capture().name}, live` }
						class="liveFrame"
						ref={ holdFrame }
					/>
				</Show>
			</div>
			<Show when={ used().length > 0 }>
				<div class="codePartHeader">
					<h4 class="codePartTitle">
						Colors
					</h4>
					<Show when={ colors().size > 0 }>
						<button class="textButton" onClick={ () => setColors( new Map() ) }>
							Reset
						</button>
					</Show>
				</div>
				<div class="colorEdits">
					<For each={ used() }>
						{ ( color ) => (
							<ColorEdit
								color={ color }
								value={ colors().get( color.name ) }
								onPick={ ( value ) => pick( color.name, value ) }
							/>
						) }
					</For>
				</div>
			</Show>
			<WindowOutline />
		</section>
	);
};

const CodeBlock = (
	props: { title: string; code: string; isCss: boolean; store: PreferenceStore }
) => (
	<section
		class="group"
		aria-label={ props.title }
	>
		<div class="groupHeader">
			<h3 class="groupTitle">
				{ props.title }
			</h3>
			<div class="row">
				<ScrollLinesCheck store={ props.store } />
				<CopyButton label="Copy" text={ () => props.code } />
			</div>
		</div>
		<Show when={ props.isCss } fallback={ <MarkupCode markup={ props.code } /> }>
			<CssCode css={ props.code } />
		</Show>
		<WindowOutline />
	</section>
);

const OtherEntry = (
	props: {
		entry: LibraryEntry;
		content: EntryContent;
		onChange: () => void;
		store: PreferenceStore;
	}
) => (
	<>
		<InfoWindow entry={ props.entry } onChange={ props.onChange } />
		<CopyImage image={ props.content.screen?.image } />
		<section class="group" aria-label="Preview">
			<h3 class="groupTitle">
				Preview
			</h3>
			{ previewOf( { entry: props.entry, content: props.content } ) }
			<WindowOutline />
		</section>
		<Show when={ props.content.html }>
			<CodeBlock
				title="HTML"
				code={ props.content.html }
				isCss={ false }
				store={ props.store }
			/>
		</Show>
		<Show when={ props.content.css }>
			<CodeBlock title="CSS" code={ props.content.css } isCss store={ props.store } />
		</Show>
	</>
);

const EntryView = (
	props: { entry: LibraryEntry; onChange: () => void; store: PreferenceStore }
) => {
	const [ content ] = createResource( () => props.entry.id, () => readEntry( props.entry ) );
	return (
		<Show when={ content() }>
			{ ( loaded ) => (
				<Switch
					fallback={ 
						<OtherEntry
							entry={ props.entry }
							content={ loaded() }
							onChange={ props.onChange }
							store={ props.store }
						/>
					 }
				>
					<Match when={ loaded().component }>
						{ ( component ) => (
							<div class="libraryLayout">
								<div class="componentDetail">
									<InfoWindow entry={ props.entry } onChange={ props.onChange } />
									<ComponentWindows
										capture={ component() }
										store={ props.store }
									/>
								</div>
								<LiveWindow component={ component() } />
							</div>
						) }
					</Match>
					<Match when={ loaded().recording }>
						<InfoWindow entry={ props.entry } onChange={ props.onChange } />
						<RecordingWindows entry={ props.entry } />
					</Match>
					<Match when={ loaded().page }>
						{ ( page ) => (
							<>
								<InfoWindow entry={ props.entry } onChange={ props.onChange } />
								<PageWindows entry={ props.entry } page={ page() } />
							</>
						) }
					</Match>
				</Switch>
			) }
		</Show>
	);
};

const siteSpecOf = async ( site: string ) =>
	specOf( site, await readEntries( await listSiteEntries( site ) ) );

const SpecView = ( props: { site: string; entries: LibraryEntry[] } ) => {
	const [ spec ] = createResource(
		() => [ props.site, props.entries ] as const,
		( [ site ] ) => siteSpecOf( site )
	);
	return (
		<Show when={ spec() }>
			{ ( srcdoc ) => (
				<iframe
					class="libraryFrame specFrame"
					title={ `${props.site} spec` }
					sandbox=""
					srcdoc={ srcdoc() }
				/>
			) }
		</Show>
	);
};

const LibraryApp = () => {
	const store = createPreferences();
	followCodeLines( store );
	const [ key, setKey ] = createSignal( currentKey() );
	const [ visited, setVisited ] = createSignal( [ currentKey() ] );
	const [ entries, { refetch } ] = createResource( listEntries, { initialValue: [] } );
	const followHash = () => {
		const next = currentKey();
		setKey( next );
		setVisited( ( previous ) =>
			previous.includes( next ) ? previous : [ ...previous, next ].slice( -keptViews )
		);
	};
	window.addEventListener( "hashchange", followHash );
	onCleanup( () => window.removeEventListener( "hashchange", followHash ) );
	onLibraryChange( () => void refetch() );
	const refresh = () => void refetch();
	const view = () => viewOf( key() );

	const sites = createMemo( () => [ ...new Set( entries().map( ( entry ) => entry.host ) ) ] );
	const entryById = ( id: string ) => entries().find( ( entry ) => entry.id === id ) ?? null;
	const openLabel = () => {
		const current = view();
		if ( current.kind === "entry" ) {
			const entry = entryById( current.id );
			return entry ? displayEntryName( entry.name ) : null;
		}
		if ( current.kind === "compare" ) return "Compare";
		if ( current.kind === "spec" ) return `${current.site} spec`;
		return null;
	};
	const tabs = () => {
		const label = openLabel();
		return [ allTab, ...sites(), ...( label && !sites().includes( label ) ? [ label ] : [] ) ];
	};
	const currentTab = () => {
		const current = view();
		if ( current.kind === "grid" ) return allTab;
		if ( current.kind === "project" ) return current.site;
		return openLabel() ?? allTab;
	};
	const pickTab = ( tab: string ) => {
		if ( tab === currentTab() ) return;
		if ( tab === allTab ) location.hash = "";
		else if ( sites().includes( tab ) ) location.hash = `project/${encodeURIComponent( tab )}`;
	};

	const viewFor = ( shown: View ): JSX.Element => {
		if ( shown.kind === "project" ) {
			return <ProjectView site={ shown.site } entries={ entries() } onChange={ refresh } />;
		}
		if ( shown.kind === "spec" ) {
			return <SpecView site={ shown.site } entries={ entries() } />;
		}
		if ( shown.kind === "compare" ) {
			const pair = () => {
				const before = entryById( shown.before );
				const after = entryById( shown.after );
				return before && after ? { before, after } : null;
			};
			return (
				<Show
					when={ pair() }
					fallback={ 
						<p class="muted empty">
							This save is gone.
						</p>
					 }
				>
					{ ( found ) => (
						<CompareView
							before={ found().before }
							after={ found().after }
						/>
					) }
				</Show>
			);
		}
		if ( shown.kind === "entry" ) {
			return (
				<Show
					when={ entryById( shown.id ) }
					fallback={ 
						<p class="muted empty">
							This save is gone.
						</p>
					 }
				>
					{ ( entry ) => (
						<EntryView entry={ entry() } onChange={ refresh } store={ store } />
					) }
				</Show>
			);
		}
		return <GridView entries={ entries() } onChange={ refresh } />;
	};

	return (
		<div class="shell">
			<main class="app">
				<div class="appTop">
					<div class="tabsRow">
						<ViewTabs
							views={ tabs() }
							current={ currentTab() }
							overflow="scroll"
							onPick={ pickTab }
						/>
					</div>
				</div>
				<div class="appBody library">
					<For each={ visited() }>
						{ ( visitedKey ) => (
							<div class="libraryView" hidden={ visitedKey !== key() }>
								{ viewFor( viewOf( visitedKey ) ) }
							</div>
						) }
					</For>
				</div>
			</main>
			<TabFrame />
		</div>
	);
};

const app = document.getElementById( "app" );
if ( app ) render( () => <LibraryApp />, app );
