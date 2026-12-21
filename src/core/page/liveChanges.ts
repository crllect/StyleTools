import { stateLabels } from "../../shared/capture/components";
import { valueChangeText } from "../../shared/changes";
import type { ColorScheme } from "../../shared/color/colorScheme";
import type { ElementAnchor } from "../../shared/elementAnchor";
import type { NodeRef } from "../../shared/properties";
import type { MotionEngine } from "../../tools/motion/engine";
import { shortNameOf } from "../selectors/selector";
import type { ColorSchemeSwitch } from "../styles/colorScheme";
import type { StatePins } from "../styles/statePins";
import type { VariableEdits } from "../styles/variableEdits";
import type { ChangeSource } from "./changeSources";
import { changeIf, pageWideChange } from "./changeSources";

type RefOf = ( element: Element ) => NodeRef;

const shownClasses = 2;

const schemeLabels: Record<ColorScheme, string> = { light: "Light", dark: "Dark" };

const nameOfAnchor = ( { tag, id, classes }: ElementAnchor ) =>
	`${tag}${id ? `#${id}` : ""}${
		classes.slice( 0, shownClasses ).map( ( name ) => `.${name}` ).join( "" )
	}`;

export const variableChanges = ( edits: VariableEdits, refOf: RefOf ): ChangeSource => () =>
	edits.list().map( ( { id, target, name, value, before } ) => {
		const element = target === "root" ? null : edits.elementOf( id );
		const owner = target === "root"
			? ":root"
			: element
			? shortNameOf( element )
			: nameOfAnchor( target );
		return {
			change: {
				id: `variable:${id}:${name}`,
				kind: "variable",
				label: name,
				detail: `${owner} - ${valueChangeText( before, value )}`,
				node: element ? refOf( element ) : null,
				frame: null
			},
			revert: () => edits.revert( id, name )
		};
	} );

export const pinChanges = ( pins: StatePins, refOf: RefOf ): ChangeSource => () =>
	pins.entries().map( ( { element, state } ) => {
		const node = refOf( element );
		return {
			change: {
				id: `state:${node.id}`,
				kind: "state",
				label: shortNameOf( element ),
				detail: `Forced ${stateLabels[state].toLowerCase()}`,
				node,
				frame: null
			},
			revert: () => void pins.pin( element, "default" )
		};
	} );

export const colorSchemeChanges = ( scheme: ColorSchemeSwitch ): ChangeSource => () => {
	const forced = scheme.forced();
	return changeIf(
		forced !== null,
		() => pageWideChange( "colorScheme", "Color scheme", forced ? schemeLabels[forced] : "" ),
		() => scheme.set( null )
	);
};

export const tokenUsageChanges = (
	shownNames: () => string[],
	clear: () => void
): ChangeSource =>
() => {
	const names = shownNames();
	return changeIf(
		names.length > 0,
		() =>
			pageWideChange(
				"tokenUsage",
				"Token usage",
				names.length === 1 ? names[0] ?? "" : `${names.length} variables`
			),
		clear
	);
};

export const speedChanges = ( motion: MotionEngine ): ChangeSource => () =>
	changeIf(
		motion.hasTimer() && motion.getRate() !== 1,
		() => pageWideChange( "speed", "Motion speed", `${motion.getRate()}×` ),
		() => {
			motion.setRate( 1 );
			motion.setTimer( false );
		}
	);

export const pauseChanges = ( isPaused: () => boolean, resume: () => void ): ChangeSource => () =>
	changeIf( isPaused(), () => pageWideChange( "pause", "Pause", "On" ), resume );
