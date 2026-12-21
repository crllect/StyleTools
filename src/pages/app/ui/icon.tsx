import type { IconName } from "../../../shared/icons";
import { iconPaths } from "../../../shared/icons";

export const Icon = ( props: { name: IconName } ) => (
	<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
		<path
			d={ iconPaths[
				props
					.name
			] }
		/>
	</svg>
);
