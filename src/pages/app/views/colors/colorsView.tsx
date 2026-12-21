import { Show, createResource } from "solid-js";
import type { ColorFormatSession } from "../../colorFormatSession";
import type { TabConnection } from "../../connection";
import type { PreferenceStore } from "../../preferences";
import { ColorConverter } from "./colorConverter";
import { ColorVision } from "./colorVision";
import { ContrastWindow, PaletteWindow, scanPageColors } from "./paletteParts";
import { PickerSettings, RecentColors, createPickedColors } from "./pickerParts";

export const ColorsView = (
	props: {
		tabId: number;
		store: PreferenceStore;
		connection: TabConnection;
		colorFormat: ColorFormatSession;
	}
) => {
	const preferences = () => props.store.preferences();
	const colorFormat = () => props.colorFormat.format();
	const picked = createPickedColors();
	const [ report, { refetch } ] = createResource(
		() => ( { counts: preferences().countsTextOpacity } ),
		( { counts } ) => scanPageColors( props.tabId, counts )
	);
	return (
		<div class="stack" aria-label="Colors">
			<PickerSettings store={ props.store } colorFormat={ props.colorFormat } />
			<ColorConverter
				picked={ () => picked()[0] ?? null }
				preferred={ colorFormat }
			/>
			<RecentColors picked={ picked() } format={ colorFormat() } />
			<Show
				when={ report() }
				fallback={ 
					<p class="muted">
						{ report.loading
							? "Reading the page's colors"
							: "Couldn't read this page's colors" }
					</p>
				 }
			>
				{ ( current ) => (
					<>
						<PaletteWindow
							report={ current() }
							format={ colorFormat() }
							countsOpacity={ preferences().countsTextOpacity }
							onCountsOpacity={ ( counts ) =>
								props.store.set( "countsTextOpacity", counts ) }
							onRescan={ () => void refetch() }
						/>
						<ContrastWindow
							pairs={ current().pairs }
							format={ colorFormat() }
						/>
					</>
				) }
			</Show>
			<ColorVision connection={ props.connection } />
		</div>
	);
};
