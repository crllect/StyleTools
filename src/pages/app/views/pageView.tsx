import { For, Index, Show } from "solid-js";
import { sendRequest } from "../../../shared/protocol";
import type { PageAction, PageEntry, PageListName, PageState } from "../../../shared/toolViews";
import type { TabConnection } from "../connection";
import { createPolled } from "../polled";
import { WindowOutline } from "../ui/chrome";
import { Check, Control, Segmented, Settings } from "../ui/controls";
import { StackingView } from "./inspect/stackingView";

const pollMs = 400;

const schemeChoices = [ "system", "light", "dark" ] as const;

const schemeLabels: Record<typeof schemeChoices[number], string> = {
	system: "System",
	light: "Light",
	dark: "Dark"
};

type Switch = {
	key: "outlined" | "cssDisabled" | "shadowRootsOpen" | "baselineVisible";
	label: string;
};

const switches: Switch[] = [
	{ key: "outlined", label: "Outline every element" },
	{ key: "cssDisabled", label: "Disable page CSS" },
	{ key: "shadowRootsOpen", label: "Reach into closed shadow roots" }
];

const EntryList = (
	props: {
		entries: PageEntry[];
		list: PageListName;
		empty: string;
		act: ( action: PageAction ) => void;
	}
) => (
	<Show
		when={ props.entries.length > 0 }
		fallback={ 
			<p class="muted small">
				{ props.empty }
			</p>
		 }
	>
		<div class="list">
			<Index each={ props.entries }>
				{ ( entry ) => (
					<button
						class="listItem"
						onPointerEnter={ () =>
							props.act( {
								kind: "highlight",
								list: props.list,
								index: entry().index
							} ) }
						onPointerLeave={ () =>
							props.act( { kind: "highlight", list: props.list, index: null } ) }
						onClick={ () =>
							props.act( {
								kind: "reveal",
								list: props.list,
								index: entry().index
							} ) }
					>
						{ entry().label }
						<Show when={ entry().frame }>
							{ ( frame ) => (
								<span class="muted">
									{ `  ${frame()}` }
								</span>
							) }
						</Show>
					</button>
				) }
			</Index>
		</div>
	</Show>
);

export const PageView = ( props: { connection: TabConnection } ) => {
	const polled = createPolled(
		async () =>
			( await sendRequest( {
				type: "toolState",
				tabId: props.connection.tabId,
				tool: "Page"
			} ) ) as PageState | null,
		pollMs
	);
	const act = ( action: PageAction ) => {
		props.connection.toolAction( { tool: "Page", action } );
		polled.refreshSoon();
	};
	return (
		<Show
			when={ polled.value() }
			fallback={ 
				<p class="muted">
					Loading
				</p>
			 }
		>
			{ ( state ) => (
				<div class="stack" aria-label="Page">
					<Settings title="Page">
						<Control label="Color scheme">
							<Segmented
								ariaLabel="Color scheme"
								options={ schemeChoices }
								value={ state().colorScheme ?? "system" }
								label={ ( choice ) => schemeLabels[choice] }
								onPick={ ( choice ) =>
									act( {
										kind: "colorScheme",
										value: choice === "system" ? null : choice
									} ) }
								onReset={ () => act( { kind: "colorScheme", value: null } ) }
							/>
						</Control>
						<Control label="Show">
							<For each={ switches }>
								{ ( { key, label } ) => (
									<Check
										label={ label }
										checked={ state()[key] }
										onChange={ ( value ) => act( { kind: key, value } ) }
									/>
								) }
							</For>
						</Control>
						<Control label="Baseline">
							<span class="row">
								<Check
									label="Baseline grid every"
									checked={ state().baselineVisible }
									onChange={ ( value ) =>
										act( { kind: "baselineVisible", value } ) }
								/>
								<input
									class="input narrow"
									type="number"
									min="2"
									aria-label="Baseline step"
									value={ state().baselineStep }
									onChange={ ( event ) =>
										act( {
											kind: "baselineStep",
											value: event.currentTarget.valueAsNumber
										} ) }
									onDblClick={ () => act( { kind: "baselineStep", value: 8 } ) }
								/>
								px
							</span>
						</Control>
					</Settings>
					<section class="group" aria-label="Z-index">
						<div class="groupHeader">
							<h3 class="groupTitle">
								Z-index
							</h3>
							<button
								class="miniButton"
								aria-pressed={ state().isPicking }
								onClick={ () => act( { kind: "pickStacking" } ) }
							>
								{ state().isPicking ? "Click an element" : "Explain an element" }
							</button>
						</div>
						<Show
							when={ state().explanation }
							fallback={ 
								<p class="muted small">
									Pick an element to see what it stacks against.
								</p>
							 }
						>
							{ ( report ) => <StackingView report={ report() } /> }
						</Show>
						<details class="pageList">
							<summary>
								Every element with a z-index{" "}
								<span class="muted">
									{ state().layers.length }
								</span>
							</summary>
							<EntryList
								entries={ state().layers }
								list="layers"
								empty="No element sets a z-index."
								act={ act }
							/>
						</details>
						<WindowOutline />
					</section>
					<section class="group" aria-label="Fonts">
						<h3 class="groupTitle">
							Fonts in use
						</h3>
						<For each={ state().fonts }>
							{ ( font ) => (
								<div class="listItem">
									{ font }
								</div>
							) }
						</For>
						<WindowOutline />
					</section>
					<section class="group" aria-label="Horizontal overflow">
						<h3 class="groupTitle">
							Horizontal overflow
						</h3>
						<EntryList
							entries={ state().overflowing }
							list="overflowing"
							empty="Nothing is wider than the viewport."
							act={ act }
						/>
						<WindowOutline />
					</section>
					<button class="textButton" onClick={ () => act( { kind: "rescan" } ) }>
						Rescan page
					</button>
				</div>
			) }
		</Show>
	);
};
