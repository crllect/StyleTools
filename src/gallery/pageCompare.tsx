import { For, Match, Show, Switch, createMemo, createResource, createSignal, onCleanup } from "solid-js";
import type { LibraryEntry } from "../library/model";
import { readEntry, readEntryFile, readEntryJson, readPageDocument, readSnapshot } from "../library/store";
import { WindowOutline } from "../pages/app/ui/chrome";
import { Check, Control, Segmented, Settings } from "../pages/app/ui/controls";
import type { StoredPage } from "../shared/capture/pageCapture";
import type { ElementChange, PageElements, RuleChange, RuleText } from "../shared/capture/pageCompare";
import { diffElements, diffRules, emptyElements } from "../shared/capture/pageCompare";
import type { PixelComparison } from "../shared/engineJobs";
import type { ProfileData } from "../shared/profile";
import { comparisonOf, functionComparisonOf } from "../shared/profile";
import { runEngineJob } from "../worker/client";
import { ScaledSnapshot } from "./pageEntry";

const compareModes = [ "Side by side", "Onion skin", "Slider", "Difference" ] as const;

type CompareMode = typeof compareModes[number];

const shownChanges = 300;
const shownStyleChanges = 6;

type Snapshot = {
	entry: LibraryEntry;
	page: StoredPage;
	html: string;
	elements: PageElements;
	profile: ProfileData | null;
	screenshot: Blob | null;
	rules: RuleText[];
};

const dateText = ( savedAt: number ) =>
	new Date( savedAt ).toLocaleString( undefined, { dateStyle: "medium", timeStyle: "short" } );

export const buildLabelOf = ( entry: LibraryEntry, page: StoredPage | null ) =>
	page?.label || page?.build || dateText( entry.savedAt );

const captionOf = ( { entry, page }: Snapshot ) =>
	`${buildLabelOf( entry, page )} - ${dateText( entry.savedAt )}`;

const styleTextsIn = ( root: ParentNode ): string[] =>
	[ ...root.querySelectorAll( "style, template" ) ].flatMap( ( element ) =>
		element instanceof HTMLTemplateElement
			? styleTextsIn( element.content )
			: [ element.textContent ?? "" ]
	);

const preludeOf = ( rule: CSSRule ) => rule.cssText.slice( 0, rule.cssText.indexOf( "{" ) ).trim();

const flatRulesOf = ( rules: CSSRuleList, context: string ): RuleText[] =>
	[ ...rules ].flatMap( ( rule ) => {
		if ( rule instanceof CSSStyleRule ) {
			const key = `${context}${rule.selectorText}`;
			return [
				{ key, text: rule.style.cssText },
				...flatRulesOf( rule.cssRules, `${key} ` )
			];
		}
		if ( rule instanceof CSSGroupingRule ) {
			return flatRulesOf( rule.cssRules, `${context}${preludeOf( rule )} ` );
		}
		return [ { key: `${context}${preludeOf( rule ) || rule.cssText}`, text: rule.cssText } ];
	} );

export const rulesOfHtml = ( html: string ): RuleText[] => {
	const parsed = new DOMParser().parseFromString( html, "text/html" );
	return styleTextsIn( parsed ).flatMap( ( text ) => {
		const sheet = new CSSStyleSheet();
		sheet.replaceSync( text );
		return flatRulesOf( sheet.cssRules, "" );
	} );
};

const snapshotOf = async ( entry: LibraryEntry ): Promise<Snapshot | null> => {
	const page = ( await readEntry( entry ) )?.page;
	if ( !page ) return null;
	const [ html, raw, elements, profile, screenshot ] = await Promise.all( [
		readPageDocument( entry, page ),
		readSnapshot( entry ),
		readEntryJson<PageElements>( entry, page.elements ),
		page.profile ? readEntryJson<ProfileData>( entry, page.profile ) : null,
		page.screenshot ? readEntryFile( entry, page.screenshot ) : null
	] );
	return {
		entry,
		page,
		html: html ?? "",
		elements: elements ?? emptyElements,
		profile,
		screenshot,
		rules: rulesOfHtml( raw ?? "" )
	};
};

const objectUrlOf = ( blob: Blob | null ) => {
	if ( !blob ) return null;
	const url = URL.createObjectURL( blob );
	onCleanup( () => URL.revokeObjectURL( url ) );
	return url;
};

const showDifference = ( canvas: HTMLCanvasElement, comparison: PixelComparison ) => {
	canvas.width = comparison.width;
	canvas.height = comparison.height;
	canvas.getContext( "bitmaprenderer" )?.transferFromImageBitmap( comparison.image );
	canvas.dataset.regions = JSON.stringify( comparison.regions );
};

const percentText = ( part: number, whole: number ) =>
	whole === 0 ? "0%" : `${Number( ( part / whole * 100 ).toFixed( 2 ) )}%`;

const regionsText = ( count: number ) => ( count === 1 ? "1 region" : `${count} regions` );

const differenceText = ( { regions, changed, width, height }: PixelComparison ) =>
	`${regionsText( regions.length )}, ${percentText( changed, width * height )} of pixels changed`;

const DifferenceView = ( props: { before: Blob; after: Blob; width: number } ) => {
	const [ result ] = createResource(
		() => [ props.before, props.after ] as const,
		( [ before, after ] ) => runEngineJob( "pixelDiff", { before, after } )
	);
	return (
		<Show
			when={ result() }
			fallback={ 
				<Show when={ result.state === "ready" }>
					<p class="muted">
						The screenshots can't be compared.
					</p>
				</Show>
			 }
		>
			{ ( found ) => (
				<>
					<div class="compareStack" style={ { "max-width": `${props.width}px` } }>
						<canvas
							ref={ ( canvas ) => showDifference( canvas, found() ) }
							class="compareImage differenceImage"
							aria-label="Difference"
						/>
					</div>
					<p class="muted small" role="status">
						{ differenceText( found() ) }
					</p>
				</>
			) }
		</Show>
	);
};

const ImageStack = (
	props: {
		before: Blob;
		after: Blob;
		mode: "Onion skin" | "Slider";
		amount: number;
		width: number;
	}
) => {
	const beforeUrl = objectUrlOf( props.before );
	const afterUrl = objectUrlOf( props.after );
	return (
		<div class="compareStack" style={ { "max-width": `${props.width}px` } }>
			<img class="compareImage" src={ beforeUrl ?? "" } alt="Before" />
			<img
				class="compareImage compareTop"
				src={ afterUrl ?? "" }
				alt="After"
				style={ props.mode === "Onion skin"
					? { opacity: props.amount / 100 }
					: { "clip-path": `inset(0 0 0 ${props.amount}%)` } }
			/>
			<Show when={ props.mode === "Slider" }>
				<span class="compareDivider" style={ { left: `${props.amount}%` } } />
			</Show>
		</div>
	);
};

const SideBySide = ( props: { before: Snapshot; after: Snapshot } ) => (
	<div class="compareColumns">
		<For each={ [ props.before, props.after ] }>
			{ ( snapshot ) => (
				<figure class="compareColumn">
					<ScaledSnapshot
						html={ snapshot.html }
						viewport={ snapshot.page.viewport }
						title={ buildLabelOf( snapshot.entry, snapshot.page ) }
					/>
					<figcaption class="muted small">
						{ captionOf( snapshot ) }
					</figcaption>
				</figure>
			) }
		</For>
	</div>
);

const PagesWindow = ( props: { before: Snapshot; after: Snapshot } ) => {
	const [ mode, setMode ] = createSignal<CompareMode>( "Side by side" );
	const [ amount, setAmount ] = createSignal( 50 );
	const screenshots = () => {
		const before = props.before.screenshot;
		const after = props.after.screenshot;
		return before && after ? { before, after } : null;
	};
	const shownWidth = () => props.after.page.viewport.width;
	const sameViewport = () =>
		props.before.page.viewport.width === props.after.page.viewport.width
		&& props.before.page.viewport.height === props.after.page.viewport.height;
	return (
		<>
			<Settings title="Compare">
				<Control label="View">
					<Segmented
						ariaLabel="View"
						options={ compareModes }
						value={ mode() }
						label={ ( option ) => option }
						onPick={ setMode }
					/>
				</Control>
				<Show when={ mode() === "Onion skin" || mode() === "Slider" }>
					<Control label={ mode() === "Slider" ? "Position" : "Opacity" }>
						<input
							type="range"
							min="0"
							max="100"
							step="1"
							aria-label={ mode() === "Slider" ? "Position" : "Opacity" }
							value={ amount() }
							onInput={ ( event ) =>
								setAmount( Number( event.currentTarget.value ) ) }
						/>
					</Control>
				</Show>
			</Settings>
			<section class="group" aria-label="Pages">
				<h3 class="groupTitle">
					{ mode() }
				</h3>
				<Show when={ !sameViewport() && mode() !== "Side by side" }>
					<p class="muted small">
						The viewports differ; only the shared area is compared.
					</p>
				</Show>
				<Switch>
					<Match when={ mode() === "Side by side" }>
						<SideBySide before={ props.before } after={ props.after } />
					</Match>
					<Match when={ !screenshots() }>
						<p class="muted">
							No screenshot.
						</p>
					</Match>
					<Match when={ mode() === "Difference" && screenshots() }>
						{ ( images ) => (
							<DifferenceView
								before={ images().before }
								after={ images().after }
								width={ shownWidth() }
							/>
						) }
					</Match>
					<Match when={ screenshots() }>
						{ ( images ) => (
							<ImageStack
								before={ images().before }
								after={ images().after }
								mode={ mode() === "Slider" ? "Slider" : "Onion skin" }
								amount={ amount() }
								width={ shownWidth() }
							/>
						) }
					</Match>
				</Switch>
				<WindowOutline />
			</section>
		</>
	);
};

const kindLabels: Record<ElementChange["kind"], string> = {
	added: "Added",
	removed: "Removed",
	restyled: "Restyled",
	resized: "Resized",
	text: "Text",
	moved: "Moved"
};

const ChangeDetail = ( props: { change: ElementChange } ) => (
	<Show
		when={ props.change.styles.length > 0 }
		fallback={ props.change.detail }
	>
		<For each={ props.change.styles.slice( 0, shownStyleChanges ) }>
			{ ( style ) => (
				<div>
					{ `${style.property}: ${style.before} to ${style.after}` }
				</div>
			) }
		</For>
		<Show when={ props.change.styles.length > shownStyleChanges }>
			<div class="muted">
				{ `${props.change.styles.length - shownStyleChanges} more` }
			</div>
		</Show>
	</Show>
);

const countText = ( { length }: unknown[] ) =>
	length > shownChanges ? `showing the first ${shownChanges} of ${length}` : String( length );

const ElementsWindow = ( props: { changes: ElementChange[]; truncated: boolean } ) => {
	const shown = () => props.changes.slice( 0, shownChanges );
	return (
		<section class="group" aria-label="Changed elements">
			<h3 class="groupTitle">
				Changed elements{" "}
				<span class="muted">
					{ countText( props.changes ) }
				</span>
			</h3>
			<Show
				when={ shown().length > 0 }
				fallback={ 
					<p class="muted">
						No element changed.
					</p>
				 }
			>
				<table class="dataTable compareTable">
					<thead>
						<tr>
							<th>
								Change
							</th>
							<th>
								Element
							</th>
							<th>
								Detail
							</th>
						</tr>
					</thead>
					<tbody>
						<For each={ shown() }>
							{ ( change ) => (
								<tr data-kind={ change.kind }>
									<td>
										{ kindLabels[change.kind] }
									</td>
									<td title={ change.path }>
										{ change.label }
									</td>
									<td>
										<ChangeDetail change={ change } />
									</td>
								</tr>
							) }
						</For>
					</tbody>
				</table>
			</Show>
			<Show when={ props.truncated }>
				<p class="muted small">
					Only the first 4000 elements of each page are compared.
				</p>
			</Show>
			<WindowOutline />
		</section>
	);
};

const ruleKindLabels: Record<RuleChange["kind"], string> = {
	added: "Added",
	removed: "Removed",
	changed: "Changed"
};

const RulesWindow = ( props: { changes: RuleChange[] } ) => {
	const shown = () => props.changes.slice( 0, shownChanges );
	return (
		<section class="group" aria-label="Changed CSS">
			<h3 class="groupTitle">
				Changed CSS{" "}
				<span class="muted">
					{ countText( props.changes ) }
				</span>
			</h3>
			<Show
				when={ shown().length > 0 }
				fallback={ 
					<p class="muted">
						No rule changed.
					</p>
				 }
			>
				<table class="dataTable compareTable">
					<thead>
						<tr>
							<th>
								Change
							</th>
							<th>
								Rule
							</th>
							<th>
								Before
							</th>
							<th>
								After
							</th>
						</tr>
					</thead>
					<tbody>
						<For each={ shown() }>
							{ ( change ) => (
								<tr data-kind={ change.kind }>
									<td>
										{ ruleKindLabels[change.kind] }
									</td>
									<td>
										{ change.key }
									</td>
									<td>
										{ change.before }
									</td>
									<td>
										{ change.after }
									</td>
								</tr>
							) }
						</For>
					</tbody>
				</table>
			</Show>
			<WindowOutline />
		</section>
	);
};

const toneOf = ( row: { isWorse: boolean; isBetter: boolean } ) =>
	row.isWorse ? "bad" : row.isBetter ? "good" : undefined;

const DeltaTable = (
	props: {
		heading: string;
		rows: {
			label: string;
			before: string;
			after: string;
			delta: string;
			isWorse: boolean;
			isBetter: boolean;
		}[];
	}
) => (
	<table class="dataTable compareTable">
		<thead>
			<tr>
				<th>
					{ props.heading }
				</th>
				<th>
					Before
				</th>
				<th>
					After
				</th>
				<th>
					Change
				</th>
			</tr>
		</thead>
		<tbody>
			<For each={ props.rows }>
				{ ( row ) => (
					<tr>
						<td>
							{ row.label }
						</td>
						<td>
							{ row.before }
						</td>
						<td>
							{ row.after }
						</td>
						<td data-tone={ toneOf( row ) }>
							{ row.delta }
						</td>
					</tr>
				) }
			</For>
		</tbody>
	</table>
);

const PerformanceWindow = ( props: { before: ProfileData | null; after: ProfileData | null } ) => (
	<section class="group" aria-label="Performance">
		<h3 class="groupTitle">
			Performance
		</h3>
		<Show
			when={ props.before && props.after
				? { before: props.before, after: props.after }
				: null }
			fallback={ 
				<p class="muted">
					{ props.before || props.after
						? "Only one snapshot has a profile."
						: "No profiles." }
				</p>
			 }
		>
			{ ( profiles ) => (
				<>
					<DeltaTable
						heading="Metric"
						rows={ comparisonOf( profiles().before, profiles().after ) }
					/>
					<Show
						when={ functionComparisonOf( profiles().before, profiles().after ).length
							> 0 }
					>
						<DeltaTable
							heading="Function"
							rows={ functionComparisonOf( profiles().before, profiles().after ) }
						/>
					</Show>
				</>
			) }
		</Show>
		<WindowOutline />
	</section>
);

const ComparedSnapshots = ( props: { before: Snapshot; after: Snapshot } ) => {
	const elementChanges = createMemo( () =>
		diffElements( props.before.elements, props.after.elements )
	);
	const ruleChanges = createMemo( () => diffRules( props.before.rules, props.after.rules ) );
	return (
		<>
			<PagesWindow before={ props.before } after={ props.after } />
			<ElementsWindow
				changes={ elementChanges() }
				truncated={ props.before.elements.truncated || props.after.elements.truncated }
			/>
			<RulesWindow changes={ ruleChanges() } />
			<PerformanceWindow before={ props.before.profile } after={ props.after.profile } />
		</>
	);
};

export const CompareView = ( props: { before: LibraryEntry; after: LibraryEntry } ) => {
	const [ snapshots ] = createResource(
		() => [ props.before, props.after ] as const,
		async ( [ before, after ] ) => {
			const [ first, second ] = await Promise.all( [
				snapshotOf( before ),
				snapshotOf( after )
			] );
			return first && second ? { before: first, after: second } : null;
		}
	);
	return (
		<Show
			when={ snapshots() }
			fallback={ 
				<Show when={ snapshots.state === "ready" }>
					<p class="muted empty">
						These snapshots can't be read.
					</p>
				</Show>
			 }
		>
			{ ( loaded ) => (
				<ComparedSnapshots
					before={ loaded().before }
					after={ loaded().after }
				/>
			) }
		</Show>
	);
};

const HistoryRow = (
	props: {
		entry: LibraryEntry;
		picked: boolean;
		disabled: boolean;
		onPick: ( picked: boolean ) => void;
	}
) => {
	const [ content ] = createResource( () => props.entry, readEntry );
	return (
		<tr>
			<td>
				<Check
					label={ buildLabelOf( props.entry, content()?.page ?? null ) }
					checked={ props.picked }
					disabled={ props.disabled }
					onChange={ props.onPick }
				/>
			</td>
			<td>
				{ dateText( props.entry.savedAt ) }
			</td>
			<td>
				<button
					class="textButton"
					onClick={ () => location.hash = `entry/${props.entry.id}` }
				>
					Open
				</button>
			</td>
		</tr>
	);
};

export const compareHashOf = ( first: LibraryEntry, second: LibraryEntry ) => {
	const [ older, newer ] = [ first, second ].sort( ( a, b ) => a.savedAt - b.savedAt );
	return `compare/${older?.id ?? ""}/${newer?.id ?? ""}`;
};

export const SiteHistory = ( props: { pages: LibraryEntry[] } ) => {
	const [ picked, setPicked ] = createSignal<string[]>( [] );
	const pick = ( id: string, isPicked: boolean ) =>
		setPicked( ( current ) =>
			isPicked
				? [ ...current.filter( ( other ) => other !== id ), id ].slice( -2 )
				: current.filter( ( other ) => other !== id )
		);
	const pickedEntries = () => props.pages.filter( ( entry ) => picked().includes( entry.id ) );
	const compare = () => {
		const [ first, second ] = pickedEntries();
		if ( first && second ) location.hash = compareHashOf( first, second );
	};
	return (
		<section class="group" aria-label="History">
			<div class="groupHeader">
				<h3 class="groupTitle">
					History
				</h3>
				<button
					class="textButton"
					disabled={ pickedEntries().length < 2 }
					onClick={ compare }
				>
					Compare
				</button>
			</div>
			<table class="dataTable historyTable">
				<thead>
					<tr>
						<th>
							Build
						</th>
						<th>
							Saved
						</th>
						<th />
					</tr>
				</thead>
				<tbody>
					<For each={ props.pages }>
						{ ( entry ) => (
							<HistoryRow
								entry={ entry }
								picked={ picked().includes( entry.id ) }
								disabled={ picked().length >= 2 && !picked().includes( entry.id ) }
								onPick={ ( isPicked ) => pick( entry.id, isPicked ) }
							/>
						) }
					</For>
				</tbody>
			</table>
			<WindowOutline />
		</section>
	);
};
