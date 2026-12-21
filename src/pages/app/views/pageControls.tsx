import type { ComponentState } from "../../../shared/capture/components";
import { componentStates, stateLabels } from "../../../shared/capture/components";
import { Segmented, Settings } from "../ui/controls";

export const pauseDelaySeconds = 3;

export const StateSwitcher = (
	props: { current: ComponentState; onPick: ( state: ComponentState ) => void }
) => (
	<Settings title="States">
		<Segmented
			ariaLabel="Forced state"
			options={ componentStates }
			value={ props.current }
			label={ ( state ) => stateLabels[state] }
			onPick={ props.onPick }
			onReset={ () => props.onPick( "default" ) }
		/>
	</Settings>
);
