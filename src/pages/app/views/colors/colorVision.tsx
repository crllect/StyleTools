import { Show } from "solid-js";
import { sendRequest } from "../../../../shared/protocol";
import type { PageState, Vision } from "../../../../shared/toolViews";
import { visionLabels, visions } from "../../../../shared/toolViews";
import type { TabConnection } from "../../connection";
import { createPolled } from "../../polled";
import { Control, Segmented, Settings } from "../../ui/controls";

const pollMs = 400;

const visionTitles: Record<Vision, string> = {
	none: "Show the page's real colors",
	protanopia: "No red cones",
	deuteranopia: "No green cones",
	tritanopia: "No blue cones",
	achromatopsia: "No color"
};

export const ColorVision = ( props: { connection: TabConnection } ) => {
	const polled = createPolled(
		async () =>
			( await sendRequest( {
				type: "toolState",
				tabId: props.connection.tabId,
				tool: "Page"
			} ) ) as PageState | null,
		pollMs
	);
	const setVision = ( vision: Vision ) => {
		props.connection.toolAction( { tool: "Page", action: { kind: "vision", value: vision } } );
		polled.refreshSoon();
	};
	return (
		<Show when={ polled.value() }>
			{ ( state ) => (
				<Settings title="Color vision">
					<Control label="Simulate">
						<Segmented
							ariaLabel="Simulated color vision"
							options={ visions }
							value={ state().vision }
							label={ ( vision ) => visionLabels[vision] }
							title={ ( vision ) => visionTitles[vision] }
							onPick={ setVision }
							onReset={ () => setVision( "none" ) }
						/>
					</Control>
				</Settings>
			) }
		</Show>
	);
};
