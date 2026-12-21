import { Show } from "solid-js";
import { nudgeFirstNumber } from "../../../shared/nudge";

export const ValueField = (
	props: {
		value: string;
		swatch: string | null;
		label: string;
		title?: string;
		placeholder?: string;
		onSet: ( value: string ) => void;
		onType?: ( value: string ) => void;
	}
) => (
	<span class="valueField">
		<Show when={ props.swatch }>
			{ ( color ) => <span class="valueSwatch" style={ { background: color() } } /> }
		</Show>
		<input
			class="input valueInput"
			classList={ { hasSwatch: props.swatch !== null } }
			aria-label={ props.label }
			title={ props.title }
			placeholder={ props.placeholder }
			value={ props.value }
			onInput={ ( event ) => props.onType?.( event.currentTarget.value ) }
			onChange={ ( event ) => props.onSet( event.currentTarget.value ) }
			onKeyDown={ ( event ) => {
				const nudged = nudgeFirstNumber( event.currentTarget.value, event );
				if ( nudged === null ) return;
				event.preventDefault();
				event.currentTarget.value = nudged;
				props.onSet( nudged );
			} }
		/>
	</span>
);
