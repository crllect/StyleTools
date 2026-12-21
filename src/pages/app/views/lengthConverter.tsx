import { createEffect, createSignal } from "solid-js";
import { roundTo } from "../../../core/elements/units";
import { nudgeFirstNumber } from "../../../shared/nudge";
import { Control, Settings } from "../ui/controls";

type ConverterUnit = "px" | "rem";

type Typed = { unit: ConverterUnit; value: number | null };

const decimals = 4;
const startingPixels = 16;

const otherUnit = ( unit: ConverterUnit ): ConverterUnit => unit === "px" ? "rem" : "px";

const convert = ( value: number, from: ConverterUnit, rootFontSize: number ) =>
	from === "px"
		? roundTo( value / rootFontSize, decimals )
		: roundTo( value * rootFontSize, decimals );

const parsed = ( text: string ) => {
	const value = Number( text );
	return text.trim() !== "" && Number.isFinite( value ) ? value : null;
};

export const LengthConverter = ( props: { rootFontSize: number } ) => {
	const inputs: Partial<Record<ConverterUnit, HTMLInputElement>> = {};
	const [ typed, setTyped ] = createSignal<Typed>( { unit: "px", value: startingPixels } );

	createEffect( () => {
		const { unit, value } = typed();
		const derived = inputs[otherUnit( unit )];
		const isUsable = value !== null && props.rootFontSize > 0;
		const text = isUsable ? String( convert( value, unit, props.rootFontSize ) ) : "";
		if ( derived && derived.value !== text ) derived.value = text;
	} );

	const read = ( unit: ConverterUnit, text: string ) =>
		setTyped( { unit, value: parsed( text ) } );

	const Field = ( field: { unit: ConverterUnit; label: string; initial: string } ) => (
		<span class="row">
			<input
				ref={ ( element ) => {
					inputs[field.unit] = element;
				} }
				class="input narrow"
				type="number"
				step="any"
				aria-label={ field.label }
				value={ field.initial }
				onInput={ ( event ) => read( field.unit, event.currentTarget.value ) }
				onKeyDown={ ( event ) => {
					const nudged = nudgeFirstNumber( event.currentTarget.value, event );
					if ( nudged === null ) return;
					event.preventDefault();
					event.currentTarget.value = nudged;
					read( field.unit, nudged );
				} }
			/>
			{ field.unit }
		</span>
	);

	return (
		<Settings title="Convert">
			<Control label="px and rem">
				<Field unit="px" label="Pixels" initial={ String( startingPixels ) } />
				<Field unit="rem" label="Rem" initial="" />
				<span class="muted">
					{ `root ${roundTo( props.rootFontSize, 2 )}px` }
				</span>
			</Control>
		</Settings>
	);
};
