import { For, Show, createResource } from "solid-js";
import { parseCssColor } from "../../../../core/color/cssColor";
import type { DefinedIn, ElementProperties, ElementVariable, SiblingGap } from "../../../../shared/properties";
import { runEngineJob } from "../../../../worker/client";
import type { TabConnection } from "../../connection";
import { WindowOutline } from "../../ui/chrome";
import type { Lengths } from "../../ui/fields";
import { Field, Group } from "../../ui/fields";
import { UsesButton, createUsageToggle } from "../../ui/usesButton";
import { ValueField } from "../../ui/valueField";
import { Timeline, createMotionPoll } from "../motion/motionView";

const gapText = ( gap: SiblingGap | null, { length }: Lengths ) =>
	gap ? `${length( gap.gap )} ${gap.axis === "vertical" ? "↕" : "↔"} ${gap.name}` : "-";

export const DistancesSection = ( props: { element: ElementProperties; lengths: Lengths } ) => {
	const distances = () => props.element.distances;
	const offset = () => props.element.position.offset;
	return (
		<Group title="Distances">
			<Field label="Offset" hint="X and Y from the parent's top left corner">
				{ props.lengths.length( offset().x ) }, { props.lengths.length( offset().y ) }
			</Field>
			<Show when={ distances().parent }>
				{ ( parent ) => (
					<Field
						label="To parent"
						hint="Top, right, bottom, left, to the parent's inside edge"
					>
						{ [ parent().top, parent().right, parent().bottom, parent().left ]
							.map( props.lengths.length )
							.join( ", " ) }
					</Field>
				) }
			</Show>
			<Field label="Previous">
				{ gapText( distances().previous, props.lengths ) }
			</Field>
			<Field label="Next">
				{ gapText( distances().next, props.lengths ) }
			</Field>
		</Group>
	);
};

const definedInText = ( { selector, source }: DefinedIn ) =>
	selector ? `${selector} in ${source}` : source;

type VariableRowProps = {
	variable: ElementVariable;
	connection: TabConnection;
	uses: number | null;
	isShown: boolean;
	onToggleUses: () => void;
};

const VariableRow = ( props: VariableRowProps ) => {
	const set = ( value: string ) =>
		props.connection.setVariable( "element", props.variable.name, value );
	const swatch = () => ( parseCssColor( props.variable.value ) ? props.variable.value : null );
	return (
		<div
			class="tokenRow"
			classList={ { isNested: props.variable.depth > 0 } }
			title={ props.variable.name }
			style={ { "--depth": props.variable.depth } }
		>
			<span class="tokenText">
				<span class="tokenPath">
					{ props.variable.name }
				</span>
				<Show when={ props.variable.definedIn }>
					{ ( definedIn ) => (
						<span class="tokenSource">
							{ definedInText( definedIn() ) }
						</span>
					) }
				</Show>
				<ValueField
					value={ props.variable.value }
					swatch={ swatch() }
					label={ props.variable.name }
					placeholder="empty"
					title={ props.variable.declared
						? `Declared as ${props.variable.declared}`
						: undefined }
					onSet={ set }
				/>
			</span>
			<Show when={ props.variable.edited }>
				<button
					class="miniButton"
					onClick={ () =>
						props.connection.setVariable( "element", props.variable.name, null ) }
				>
					Revert
				</button>
			</Show>
			<Show when={ props.uses !== null }>
				<UsesButton
					count={ props.uses ?? 0 }
					isShown={ props.isShown }
					onToggle={ props.onToggleUses }
				/>
			</Show>
		</div>
	);
};

export const VariablesSection = (
	props: {
		element: ElementProperties;
		connection: TabConnection;
		usesOf: ( name: string ) => number | null;
	}
) => {
	const usage = createUsageToggle( () => props.connection.tabId );
	return (
		<Show when={ ( props.element.variables ?? [] ).length > 0 }>
			<section class="group" aria-label="Variables">
				<h3 class="groupTitle">
					Variables
				</h3>
				<For each={ props.element.variables ?? [] }>
					{ ( variable ) => (
						<VariableRow
							variable={ variable }
							connection={ props.connection }
							uses={ props.usesOf( variable.name ) }
							isShown={ usage.isShown( variable.name ) }
							onToggleUses={ () => usage.toggle( variable.name, [ variable.name ] ) }
						/>
					) }
				</For>
				<WindowOutline />
			</section>
		</Show>
	);
};

export const AnimationsSection = ( props: { connection: TabConnection } ) => {
	const { value: snapshot } = createMotionPoll( props.connection.tabId, "selection" );
	return (
		<Show when={ snapshot() && ( snapshot()?.rows.length ?? 0 ) > 0 ? snapshot() : null }>
			{ ( current ) => (
				<Timeline
					snapshot={ current() }
					act={ props.connection.motion }
					title="Animations"
				/>
			) }
		</Show>
	);
};

const channels = ( hex: string ) => parseCssColor( hex )?.rgb ?? null;

export const ContrastField = ( props: { text: string; background: string | null } ) => {
	const [ contrast ] = createResource(
		() => [ props.text, props.background ] as const,
		async ( [ text, background ] ) => {
			const textRgb = channels( text );
			const backgroundRgb = background ? channels( background ) : null;
			if ( !textRgb || !backgroundRgb ) return null;
			return runEngineJob( "measureContrast", { text: textRgb, background: backgroundRgb } );
		}
	);
	return (
		<Show when={ contrast() }>
			{ ( value ) => (
				<Field label="Contrast" hint={ `Against ${props.background}` }>
					{ value().wcag.toFixed( 2 ) }:1{" "}
					<span class="muted">
						APCA { Math.round( value().apca ) }
					</span>
				</Field>
			) }
		</Show>
	);
};
