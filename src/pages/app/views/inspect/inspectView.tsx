import { Show, createSignal } from "solid-js";
import type { LengthUnit } from "../../../../core/elements/units";
import type { ElementProperties, NodeRef, TokenProperty } from "../../../../shared/properties";
import type { TabConnection } from "../../connection";
import { WindowOutline } from "../../ui/chrome";
import { lengthsIn } from "../../ui/fields";
import { CssCode, SelectorText } from "../../ui/syntax";
import { StateSwitcher } from "../pageControls";
import { AppearanceGroup, BackgroundGroup, BorderGroup, BoxGroup, LayoutGroup, PositionGroup, TextGroup } from "./boxSections";
import { AnimationsSection, DistancesSection, VariablesSection } from "./elementSections";
import { TreeSection } from "./treeSection";

export type TokenLookup = (
	property: TokenProperty,
	value: string | number,
	preferred: string[],
	frame: string | null
) => string | null;

const CodeGroup = ( props: { css: string } ) => {
	const [ copied, setCopied ] = createSignal( false );
	const copy = async () => {
		await navigator.clipboard.writeText( props.css );
		setCopied( true );
		setTimeout( () => setCopied( false ), 900 );
	};
	return (
		<section class="group">
			<div class="groupHeader">
				<h3 class="groupTitle">
					Code
				</h3>
				<button class="miniButton" onClick={ copy }>
					{ copied() ? "Copied" : "Copy CSS" }
				</button>
			</div>
			<CssCode css={ props.css } />
			<WindowOutline />
		</section>
	);
};

export const InspectView = (
	props: {
		properties: ElementProperties;
		connection: TabConnection;
		onReveal?: ( node: NodeRef ) => void;
		tokenFor: TokenLookup;
		usesOf: ( name: string, frame: string | null ) => number | null;
		lengthUnit: LengthUnit;
	}
) => {
	const element = () => props.properties;
	const lengths = () => lengthsIn( props.lengthUnit, element().fontBases );
	const frame = () => element().tree.selected.frame;
	const tokenFor = ( property: TokenProperty, value: string | number ) =>
		props.tokenFor( property, value, element().tokenNames[property] ?? [], frame() );
	return (
		<div class="inspect" aria-label="Selection">
			<header class="selectionHeader">
				<Show when={ element().framePath.length > 0 }>
					<span class="framePath">
						{ element().framePath.join( " › " ) }
					</span>
				</Show>
				<h2 class="signature">
					<SelectorText selector={ element().shortName } />
				</h2>
				<Show when={ props.onReveal }>
					{ ( reveal ) => (
						<button
							class="miniButton"
							onClick={ () =>
								reveal()(
									element()
										.tree
										.selected
								) }
						>
							Reveal in Elements
						</button>
					) }
				</Show>
				<span class="name">
					{ element().name }
				</span>
				<code class="selector">
					{ element().selector }
				</code>
			</header>
			<Show when={ element().shadowNote }>
				<p class="muted small">
					{ element().shadowNote }
				</p>
			</Show>
			<StateSwitcher
				current={ element().forcedState ?? "default" }
				onPick={ props.connection.forceState }
			/>
			<TreeSection element={ element() } connection={ props.connection } />
			<VariablesSection
				element={ element() }
				connection={ props.connection }
				usesOf={ ( name ) => props.usesOf( name, frame() ) }
			/>
			<Show when={ element().animationCount > 0 }>
				<AnimationsSection connection={ props.connection } />
			</Show>
			<DistancesSection element={ element() } lengths={ lengths() } />

			<BoxGroup
				box={ element().box }
				distances={ element().distances }
				lengths={ lengths() }
			/>
			<PositionGroup position={ element().position } lengths={ lengths() } />
			<LayoutGroup layout={ element().layout } lengths={ lengths() } />
			<BackgroundGroup background={ element().appearance.background } tokenFor={ tokenFor } />
			<BorderGroup
				border={ element().appearance.border }
				lengths={ lengths() }
				tokenFor={ tokenFor }
			/>
			<AppearanceGroup
				appearance={ element().appearance }
				lengths={ lengths() }
				tokenFor={ tokenFor }
			/>
			<Show when={ element().text }>
				{ ( text ) => (
					<TextGroup
						text={ text() }
						lengths={ lengths() }
						lengthUnit={ props.lengthUnit }
						rootFontSize={ element().fontBases.root }
						tokenFor={ tokenFor }
					/>
				) }
			</Show>

			<CodeGroup css={ element().css } />
		</div>
	);
};
