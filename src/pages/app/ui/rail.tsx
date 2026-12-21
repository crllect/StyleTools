import { For } from "solid-js";
import { schemeIconOf, toolIcons } from "../../../shared/icons";
import type { LayerState, ToolToggle } from "../../../shared/layer";
import { isToolOn, pointerTools, switchTools, toolKeys, toolLabels } from "../../../shared/layer";
import { sendRequest } from "../../../shared/protocol";
import { Icon } from "./icon";

type RailProps = { layer: LayerState | null; onToggle: ( tool: ToolToggle ) => void };

const RailButton = ( props: RailProps & { tool: ToolToggle } ) => (
	<button
		class="railButton"
		aria-label={ toolLabels[props.tool] }
		title={ `${toolLabels[props.tool]} (${toolKeys[props.tool]})` }
		aria-pressed={ props.layer ? isToolOn( props.tool, props.layer ) : false }
		disabled={ !props.layer }
		onClick={ () => props.onToggle( props.tool ) }
	>
		<Icon
			name={ props.tool === "scheme"
				? schemeIconOf( props.layer?.colorScheme ?? null )
				: toolIcons[props.tool] }
		/>
	</button>
);

export const Rail = ( props: RailProps ) => (
	<nav class="rail" aria-label="Tools">
		<For each={ pointerTools }>
			{ ( tool ) => (
				<RailButton
					tool={ tool }
					layer={ props.layer }
					onToggle={ props.onToggle }
				/>
			) }
		</For>
		<span class="railDivider" />
		<For each={ switchTools }>
			{ ( tool ) => (
				<RailButton
					tool={ tool }
					layer={ props.layer }
					onToggle={ props.onToggle }
				/>
			) }
		</For>
		<button
			class="railButton railLibrary"
			aria-label="Library"
			title="Library"
			onClick={ () => void sendRequest( { type: "openLibrary" } ) }
		>
			<Icon name="library" />
		</button>
	</nav>
);
