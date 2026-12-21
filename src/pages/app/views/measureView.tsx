import { For, Index, Show, createSignal } from "solid-js";
import type { LengthUnit } from "../../../core/elements/units";
import { formatLengthIn, lengthUnits } from "../../../core/elements/units";
import { sendRequest } from "../../../shared/protocol";
import type { MeasureAction, MeasureEntry, MeasureOptions, MeasurePoint, MeasureState, MeasureSwitch } from "../../../shared/toolViews";
import { measureShapes, measureUnits } from "../../../shared/toolViews";
import type { TabConnection } from "../connection";
import { createPolled } from "../polled";
import { WindowOutline } from "../ui/chrome";
import { Check, Control, Segmented, Settings } from "../ui/controls";
import { LengthConverter } from "./lengthConverter";

const pollMs = 250;

type OptionSwitch = { key: MeasureSwitch; label: string };

const snapSwitches: OptionSwitch[] = [
	{ key: "snapsToCenter", label: "Viewport center" },
	{ key: "snapsToExtended", label: "Extended edges" }
];

const snapFromSwitches: OptionSwitch[] = [
	{ key: "snapsFromEdges", label: "Corners and edges" },
	{ key: "snapsFromCenter", label: "Center" }
];

const snapToSwitches: OptionSwitch[] = [
	{ key: "snapsToBoxes", label: "Element edges" },
	{ key: "snapsToPixels", label: "Pixel edges" },
	{ key: "snapsToMeasurements", label: "Measurements" }
];

const OptionChecks = (
	props: {
		switches: OptionSwitch[];
		options: MeasureOptions;
		onChange: ( key: MeasureSwitch, checked: boolean ) => void;
	}
) => (
	<For each={ props.switches }>
		{ ( { key, label } ) => (
			<Check
				label={ label }
				checked={ props.options[key] }
				onChange={ ( checked ) => props.onChange( key, checked ) }
			/>
		) }
	</For>
);

const shapeLabels: Record<MeasureEntry["shape"], string> = {
	rectangle: "Rectangle",
	line: "Line",
	circle: "Circle"
};

const axisLabels = ( { label }: MeasurePoint ) =>
	/^\d+$/.test( label ) ? [ `X${label}`, `Y${label}` ] : [ `${label} X`, `${label} Y` ];

const MeasurementWindow = (
	props: {
		entry: MeasureEntry;
		lengthUnit: LengthUnit;
		onSelect: ( selected: boolean ) => void;
		onDelete: () => void;
	}
) => {
	const pickWindow = ( event: MouseEvent ) => {
		const isControl = event.target instanceof Element
			&& event.target.closest( "summary, button, input, a" ) !== null;
		if ( !props.entry.isSelected ) props.onSelect( true );
		else if ( !isControl ) props.onSelect( false );
	};
	const [ showsMore, setShowsMore ] = createSignal( false );
	const title = () => `${shapeLabels[props.entry.shape]} ${props.entry.index + 1}`;
	const length = ( pixels: number, unit = props.lengthUnit ) =>
		formatLengthIn( pixels, unit, props.entry.fontBases );
	const coordinates = () =>
		props.entry.points.flatMap( ( point ) => {
			const [ xLabel = "", yLabel = "" ] = axisLabels( point );
			return [ { label: xLabel, pixels: point.x }, { label: yLabel, pixels: point.y } ];
		} );
	return (
		<section
			class="group"
			aria-label={ title() }
			aria-current={ props.entry.isSelected }
			data-measurement={ props.entry.index }
			onClick={ pickWindow }
		>
			<div class="groupHeader">
				<h3 class="groupTitle">
					{ title() }
				</h3>
				<button
					class="miniButton"
					onClick={ ( event ) => {
						event.stopPropagation();
						props.onDelete();
					} }
				>
					Delete
				</button>
			</div>
			<table class="readout" aria-label={ `${title()} readout` }>
				<thead>
					<tr>
						<th />
						<th scope="col">
							X
						</th>
						<th scope="col">
							Y
						</th>
					</tr>
				</thead>
				<tbody>
					<For each={ props.entry.points }>
						{ ( point ) => (
							<tr>
								<th scope="row">
									{ point.label }
								</th>
								<td>
									{ length( point.x ) }
								</td>
								<td>
									{ length( point.y ) }
								</td>
							</tr>
						) }
					</For>
					<For each={ props.entry.sizes }>
						{ ( size ) => (
							<tr>
								<th scope="row">
									{ size.label }
								</th>
								<td colSpan={ 2 }>
									{ size.pixels === undefined
										? size.text
										: length( size.pixels ) }
								</td>
							</tr>
						) }
					</For>
				</tbody>
			</table>
			<details
				class="readoutMore"
				open={ showsMore() }
				onToggle={ ( event ) => setShowsMore( event.currentTarget.open ) }
			>
				<summary>
					Show more
				</summary>
				<table class="readout" aria-label={ `${title()} coordinates` }>
					<thead>
						<tr>
							<th />
							<For each={ lengthUnits }>
								{ ( unit ) => (
									<th scope="col">
										{ unit }
									</th>
								) }
							</For>
						</tr>
					</thead>
					<tbody>
						<For each={ coordinates() }>
							{ ( coordinate ) => (
								<tr>
									<th scope="row">
										{ coordinate.label }
									</th>
									<For each={ lengthUnits }>
										{ ( unit ) => (
											<td>
												{ length( coordinate.pixels, unit ) }
											</td>
										) }
									</For>
								</tr>
							) }
						</For>
					</tbody>
				</table>
			</details>
			<WindowOutline selected={ props.entry.isSelected } />
		</section>
	);
};

export const MeasureView = ( props: { connection: TabConnection; lengthUnit: LengthUnit } ) => {
	const polled = createPolled(
		async () =>
			( await sendRequest( {
				type: "toolState",
				tabId: props.connection.tabId,
				tool: "Ruler"
			} ) ) as MeasureState | null,
		pollMs
	);
	const act = ( action: MeasureAction ) => {
		props.connection.toolAction( { tool: "Ruler", action } );
		polled.refreshSoon();
	};
	const setOption = ( key: keyof MeasureOptions, value: boolean | number ) =>
		act( { kind: "option", key, value } );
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
				<div class="stack" aria-label="Measure">
					<Settings label="Measure">
						<div class="groupHeader">
							<h3 class="settingsTitle">
								Measure
							</h3>
							<Show when={ state().measurements.length > 0 }>
								<button
									class="textButton"
									onClick={ () => act( { kind: "clearAll" } ) }
								>
									Clear all
								</button>
							</Show>
						</div>
						<Control label="Shape">
							<Segmented
								ariaLabel="Shape"
								options={ measureShapes }
								value={ state().shape }
								label={ ( shape ) => shape }
								onPick={ ( shape ) => act( { kind: "shape", shape } ) }
							/>
						</Control>
						<Control label="Units">
							<Segmented
								ariaLabel="Units"
								options={ measureUnits }
								value={ state().unit }
								label={ ( unit ) => unit }
								onPick={ ( unit ) => act( { kind: "unit", unit } ) }
								onReset={ () => act( { kind: "unit", unit: "px" } ) }
							/>
						</Control>
						<Control label="Snapping">
							<Check
								label="Snap"
								checked={ state().options.snapsToEdges }
								onChange={ ( checked ) => setOption( "snapsToEdges", checked ) }
							/>
							<Show when={ state().options.snapsToEdges }>
								<span class="row">
									<Check
										label="Grid every"
										checked={ state().options.snapsToGrid }
										onChange={ ( checked ) =>
											setOption( "snapsToGrid", checked ) }
									/>
									<input
										class="input narrow"
										type="number"
										min="2"
										aria-label="Grid size"
										value={ state().options.gridSize }
										onChange={ ( event ) =>
											setOption(
												"gridSize",
												event.currentTarget.valueAsNumber
											) }
										onDblClick={ () => setOption( "gridSize", 8 ) }
									/>
									px
								</span>
								<OptionChecks
									switches={ snapSwitches }
									options={ state().options }
									onChange={ setOption }
								/>
							</Show>
						</Control>
						<Show when={ state().options.snapsToEdges }>
							<Control label="Snap from">
								<OptionChecks
									switches={ snapFromSwitches }
									options={ state().options }
									onChange={ setOption }
								/>
							</Control>
							<Control label="Snap to">
								<OptionChecks
									switches={ snapToSwitches }
									options={ state().options }
									onChange={ setOption }
								/>
							</Control>
						</Show>
						<Control label="Measurements">
							<Show
								when={ state().measurements.length > 0 }
								fallback={ 
									<span class="muted">
										Drag on the page to measure
									</span>
								 }
							>
								<span>
									{ state().measurements.length }
								</span>
							</Show>
						</Control>
						<Control label="Show">
							<Check
								label="Edge rulers"
								checked={ state().options.edgeRulersVisible }
								onChange={ ( checked ) =>
									setOption( "edgeRulersVisible", checked ) }
							/>
						</Control>
					</Settings>
					<LengthConverter rootFontSize={ state().rootFontSize } />
					<Index each={ state().measurements }>
						{ ( entry ) => (
							<MeasurementWindow
								entry={ entry() }
								lengthUnit={ props.lengthUnit }
								onSelect={ ( selected ) =>
									act( {
										kind: "select",
										index: selected ? entry().index : null
									} ) }
								onDelete={ () => act( { kind: "delete", index: entry().index } ) }
							/>
						) }
					</Index>
				</div>
			) }
		</Show>
	);
};
