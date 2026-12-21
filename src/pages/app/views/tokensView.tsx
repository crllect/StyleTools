import { For, Show, createMemo, createResource, createSignal, onCleanup } from "solid-js";
import { parseCssColor } from "../../../core/color/cssColor";
import { nestedByReference } from "../../../core/styles/variableTree";
import type { MergedToken } from "../../../core/tokens/mergeScans";
import { plainTokenOf } from "../../../core/tokens/mergeScans";
import type { Rgb } from "../../../shared/color/colorProtocol";
import { sendRequest } from "../../../shared/protocol";
import type { ExportFormat } from "../../../shared/tokens/tokenExport";
import { exportFormats, exportTokens } from "../../../shared/tokens/tokenExport";
import { suggestionLabels, withSuggestedNames } from "../../../shared/tokens/tokenSuggestions";
import type { Token, TokenGroupTitle, TokenSuggestion } from "../../../shared/tokens/tokens";
import { groupOfToken, maxScannedFrames, modeLabelOf, pathText, tokenGroupTitles } from "../../../shared/tokens/tokens";
import { runEngineJob } from "../../../worker/client";
import type { TabConnection } from "../connection";
import { saveTokens, sourceOfTab } from "../librarySaves";
import type { TokenStore } from "../tokenStore";
import { WindowOutline } from "../ui/chrome";
import { Check, Control, Settings } from "../ui/controls";
import { UsesButton, createUsageToggle } from "../ui/usesButton";
import { ValueField } from "../ui/valueField";

type TokensViewProps = { store: TokenStore; tabId: number; url: string; connection: TabConnection };

type Edit = ( token: MergedToken, value: string ) => void;

const hiddenSummaryOf = ( tokens: Token[] ) => {
	const counts = new Map<string, number>();
	for ( const { hiddenBy } of tokens ) {
		if ( hiddenBy ) counts.set( hiddenBy, ( counts.get( hiddenBy ) ?? 0 ) + 1 );
	}
	return [ ...counts ].map( ( [ framework, count ] ) => `${count} ${framework} internals` ).join(
		", "
	);
};

const download = ( fileName: string, text: string ) => {
	const link = document.createElement( "a" );
	link.href = URL.createObjectURL( new Blob( [ text ], { type: "text/plain" } ) );
	link.download = fileName;
	link.click();
	setTimeout( () => URL.revokeObjectURL( link.href ), 1000 );
};

const Modes = ( props: { token: MergedToken } ) => (
	<>
		<For each={ props.token.modes }>
			{ ( mode ) => (
				<span class="tokenMode">
					{ modeLabelOf( mode ) }: { mode.value }
				</span>
			) }
		</For>
		<Show when={ props.token.frameLabel }>
			{ ( label ) => (
				<span class="tokenMode">
					{ label() }
				</span>
			) }
		</Show>
	</>
);

const TokenValue = ( props: { token: MergedToken; onEdit: Edit } ) => (
	<Show
		when={ props.token.source === "variable" }
		fallback={ 
			<span class="tokenValue">
				{ props.token.resolved }
			</span>
		 }
	>
		<ValueField
			value={ props.token.value }
			swatch={ props.token.hex }
			label={ props.token.name }
			onSet={ ( value ) => props.onEdit( props.token, value ) }
		/>
	</Show>
);

const TokenRow = (
	props: {
		token: MergedToken;
		depth: number;
		isShown: boolean;
		onShow: ( token: MergedToken ) => void;
		onEdit: Edit;
	}
) => (
	<div
		class="tokenRow"
		title={ props.token.name }
		style={ { "--depth": props.depth } }
	>
		<span class="tokenText">
			<span class="tokenPath">
				{ pathText( props.token.path ) }
			</span>
			<TokenValue token={ props.token } onEdit={ props.onEdit } />
			<Modes token={ props.token } />
		</span>
		<UsesButton
			count={ props.token.usage }
			isShown={ props.isShown }
			onToggle={ () => props.onShow( props.token ) }
		/>
	</div>
);

const TokenGroup = (
	props: {
		title: TokenGroupTitle;
		tokens: MergedToken[];
		isShown: ( token: MergedToken ) => boolean;
		onShow: ( token: MergedToken ) => void;
		onEdit: Edit;
	}
) => (
	<Show when={ props.tokens.length > 0 }>
		<section class="group" aria-label={ props.title }>
			<h3 class="groupTitle">
				{ props.title }{" "}
				<span class="muted">
					{ props.tokens.length }
				</span>
			</h3>
			<For each={ nestedByReference( props.tokens, ( token ) => token.value ) }>
				{ ( { item, depth } ) => (
					<TokenRow
						token={ item }
						depth={ depth }
						isShown={ props.isShown( item ) }
						onShow={ props.onShow }
						onEdit={ props.onEdit }
					/>
				) }
			</For>
			<WindowOutline />
		</section>
	</Show>
);

const labelsOfSuggestions = async ( suggestions: TokenSuggestion[] ) => {
	const colors = suggestions.flatMap( ( { hex } ) => {
		const parsed = hex ? parseCssColor( hex ) : null;
		return hex && parsed ? [ { hex, rgb: parsed.rgb } ] : [];
	} );
	const descriptions = colors.length > 0
		? await runEngineJob( "describeColors", {
			colors: colors.map( ( { rgb } ): Rgb => rgb )
		} ) ?? []
		: [];
	const oklchByHex = new Map(
		colors.map( ( { hex }, index ) => [ hex, descriptions[index]?.oklch ?? null ] )
	);
	return suggestionLabels(
		suggestions,
		( { hex } ) => ( hex ? oklchByHex.get( hex ) ?? null : null )
	);
};

const variablesText = ( count: number ) => `${count} ${count === 1 ? "variable" : "variables"}`;

const SuggestionRow = (
	props: { suggestion: TokenSuggestion; label: string; isShown: boolean; onToggle: () => void }
) => (
	<div class="tokenRow suggestionRow" title={ props.suggestion.value }>
		<div class="tokenText">
			<details>
				<summary>
					<Show when={ props.suggestion.hex }>
						{ ( hex ) => <span class="swatch" style={ { background: hex() } } /> }
					</Show>
					<span class="suggestionLabel">
						{ props.label }
					</span>
					<span class="muted">
						{ variablesText( props.suggestion.names.length ) }
					</span>
				</summary>
				<For each={ props.suggestion.names }>
					{ ( name ) => (
						<p class="tokenPath">
							{ name }
						</p>
					) }
				</For>
			</details>
		</div>
		<UsesButton
			count={ props.suggestion.usage }
			isShown={ props.isShown }
			onToggle={ props.onToggle }
		/>
	</div>
);

const SuggestionsGroup = (
	props: {
		suggestions: TokenSuggestion[];
		labels: string[];
		isShown: ( suggestion: TokenSuggestion ) => boolean;
		onToggle: ( suggestion: TokenSuggestion ) => void;
	}
) => (
	<Show when={ props.suggestions.length > 0 }>
		<section class="group" aria-label="Suggestions">
			<h3 class="groupTitle">
				Suggestions{" "}
				<span class="muted">
					{ props.suggestions.length }
				</span>
			</h3>
			<For each={ props.suggestions }>
				{ ( suggestion, index ) => (
					<SuggestionRow
						suggestion={ suggestion }
						label={ props.labels[index()] ?? suggestion.value }
						isShown={ props.isShown( suggestion ) }
						onToggle={ () => props.onToggle( suggestion ) }
					/>
				) }
			</For>
			<WindowOutline />
		</section>
	</Show>
);

const ExportBar = (
	props: { tokens: Token[]; suggestions: TokenSuggestion[]; labels: string[] }
) => {
	const [ format, setFormat ] = createSignal<ExportFormat>( "w3c" );
	const [ copied, setCopied ] = createSignal( false );
	const [ usesSuggestedNames, setUsesSuggestedNames ] = createSignal( false );
	const chosen = () => exportFormats.find( ( { id } ) => id === format() ) ?? exportFormats[0];
	const exported = () =>
		usesSuggestedNames()
			? withSuggestedNames( props.tokens, props.suggestions, props.labels )
			: props.tokens;
	const text = () => exportTokens( exported(), format() );
	const copy = async () => {
		await navigator.clipboard.writeText( text() );
		setCopied( true );
		setTimeout( () => setCopied( false ), 900 );
	};
	return (
		<section class="group exportBar" aria-label="Export">
			<h3 class="groupTitle">
				Export
			</h3>
			<div class="row">
				<select
					class="input"
					aria-label="Export format"
					onChange={ ( event ) => {
						const picked = exportFormats.find( ( { id } ) =>
							id === event.currentTarget.value
						);
						if ( picked ) setFormat( picked.id );
					} }
				>
					<For each={ exportFormats }>
						{ ( { id, label } ) => (
							<option value={ id }>
								{ label }
							</option>
						) }
					</For>
				</select>
				<button class="miniButton" onClick={ () => download( chosen().fileName, text() ) }>
					Download
				</button>
				<button class="miniButton" onClick={ copy }>
					{ copied() ? "Copied" : "Copy" }
				</button>
			</div>
			<Show when={ props.suggestions.length > 0 }>
				<Check
					label="Use suggested names"
					checked={ usesSuggestedNames() }
					onChange={ setUsesSuggestedNames }
				/>
			</Show>
			<WindowOutline />
		</section>
	);
};

export const TokensView = ( props: TokensViewProps ) => {
	const [ filter, setFilter ] = createSignal( "" );
	const [ showsInternals, setShowsInternals ] = createSignal( false );
	const [ showsUnused, setShowsUnused ] = createSignal( false );
	const scan = () => props.store.scan();
	const allTokens = () => scan()?.tokens ?? [];
	const inUse = createMemo( () => {
		const used = allTokens().filter( ( token ) => token.usage > 0 );
		return new Set(
			allTokens().filter( ( token ) =>
				token.usage > 0
				|| used.some( ( user ) => user.value.includes( `var(${token.name}` ) )
			)
		);
	} );
	const usedCount = () =>
		allTokens().filter( ( token ) => token.hiddenBy === null && inUse().has( token ) ).length;
	const unusedCount = () =>
		allTokens().filter( ( token ) => token.hiddenBy === null && !inUse().has( token ) ).length;
	const listed = createMemo( () => {
		const needle = filter().toLowerCase();
		return allTokens().filter( ( token ) =>
			( showsInternals() || token.hiddenBy === null )
			&& ( showsUnused() || inUse().has( token ) )
			&& `${token.name} ${pathText( token.path )} ${token.resolved}`.toLowerCase().includes(
				needle
			)
		);
	} );
	const hiddenSummary = () => hiddenSummaryOf( allTokens() );
	const usage = createUsageToggle( () => props.tabId );
	const showOnPage = ( token: MergedToken ) => usage.toggle( token.name, [ token.name ] );
	const suggestions = () => scan()?.suggestions ?? [];
	const [ suggestedLabels ] = createResource( () => scan()?.suggestions, labelsOfSuggestions );
	const labels = () => suggestedLabels.latest ?? [];
	const suggestionKey = ( suggestion: TokenSuggestion ) => `suggestion ${suggestion.value}`;
	let rescanTimer: ReturnType<typeof setTimeout> | undefined;
	onCleanup( () => clearTimeout( rescanTimer ) );
	const rescan = () => void props.store.load( props.tabId, props.url, true );
	const edit = ( token: MergedToken, value: string ) => {
		for ( const frame of token.frames ) {
			void sendRequest( {
				type: "setRootVariable",
				tabId: props.tabId,
				frame,
				name: token.name,
				value
			} );
		}
		clearTimeout( rescanTimer );
		rescanTimer = setTimeout( rescan, 150 );
	};
	const frameworks = () => scan()?.frameworks.join( ", " ) || "No framework detected";
	const [ saveStatus, setSaveStatus ] = createSignal( "" );
	const saveToLibrary = async () => {
		const tokens = allTokens().filter( ( token ) => token.hiddenBy === null ).map(
			plainTokenOf
		);
		await saveTokens( tokens, await sourceOfTab( props.tabId ) );
		setSaveStatus( "Saved" );
		setTimeout( () => setSaveStatus( "" ), 1200 );
	};

	return (
		<div class="tokens" aria-label="Tokens">
			<Settings label="Token options">
				<div class="groupHeader">
					<h2 class="settingsTitle">
						{ frameworks() }
					</h2>
					<div class="row">
						<button class="textButton" onClick={ () => void saveToLibrary() }>
							{ saveStatus() || "Save to Library" }
						</button>
						<button class="textButton" onClick={ rescan }>
							{ props.store.isScanning() ? "Scanning" : "Rescan" }
						</button>
					</div>
				</div>
				<Control label="Filter">
					<input
						class="input"
						placeholder="Name or value"
						aria-label="Filter tokens"
						onInput={ ( event ) => setFilter( event.currentTarget.value ) }
					/>
				</Control>
				<Control label="Show">
					<Check
						label={ `Unused (${unusedCount()})` }
						checked={ showsUnused() }
						onChange={ setShowsUnused }
					/>
					<Show when={ hiddenSummary() }>
						<label class="check switch">
							<input
								type="checkbox"
								aria-label="Show internals"
								checked={ showsInternals() }
								onChange={ ( event ) =>
									setShowsInternals( event.currentTarget.checked ) }
							/>
							{ hiddenSummary() } hidden
						</label>
					</Show>
				</Control>
				<p class="muted small">
					{ props.store.visibleTokens().length } tokens - { usedCount() } in use
					<Show when={ scan()?.capped }>
						, showing the first 3000
					</Show>
					<Show when={ ( scan()?.skippedFrames ?? 0 ) > 0 }>
						, scanned the first { maxScannedFrames } frames
					</Show>
					<Show when={ ( scan()?.unreadableSheets ?? 0 ) > 0 }>
						{ " " }- { scan()?.unreadableSheets } style sheet(s) unreadable
					</Show>
				</p>
			</Settings>
			<SuggestionsGroup
				suggestions={ suggestions() }
				labels={ labels() }
				isShown={ ( suggestion ) => usage.isShown( suggestionKey( suggestion ) ) }
				onToggle={ ( suggestion ) =>
					usage.toggle( suggestionKey( suggestion ), suggestion.names ) }
			/>
			<For each={ tokenGroupTitles }>
				{ ( title ) => (
					<TokenGroup
						title={ title }
						tokens={ listed().filter( ( token ) => groupOfToken( token ) === title ) }
						isShown={ ( token ) => usage.isShown( token.name ) }
						onShow={ showOnPage }
						onEdit={ edit }
					/>
				) }
			</For>
			<ExportBar
				tokens={ allTokens().map( plainTokenOf ) }
				suggestions={ suggestions() }
				labels={ labels() }
			/>
		</div>
	);
};
