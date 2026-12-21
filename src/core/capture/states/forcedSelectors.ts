import type { ComponentState } from "../../../shared/capture/components";
import { splitAtTopLevel } from "../../styles/cssText";

export type ForcedFlag = "hover" | "active" | "focus" | "focus-visible" | "focus-within";

export const forceAttribute = "data-st-force";

export const flagsOnElement: Record<ComponentState, ForcedFlag[]> = {
	default: [],
	hover: [ "hover" ],
	focus: [ "focus", "focus-visible", "focus-within" ],
	pressed: [ "hover", "active", "focus", "focus-within" ],
	disabled: []
};

export const flagsOnAncestors: Record<ComponentState, ForcedFlag[]> = {
	default: [],
	hover: [ "hover" ],
	focus: [ "focus-within" ],
	pressed: [ "hover", "active", "focus-within" ],
	disabled: []
};

const forcedPseudoClasses: [ RegExp, ForcedFlag ][] = [
	[ /:hover(?![\w-])/g, "hover" ],
	[ /:active(?![\w-])/g, "active" ],
	[ /:focus-visible(?![\w-])/g, "focus-visible" ],
	[ /:focus-within(?![\w-])/g, "focus-within" ],
	[ /:focus(?![\w-])/g, "focus" ]
];

const allFlags: ReadonlySet<ForcedFlag> = new Set(
	forcedPseudoClasses.map( ( [ , flag ] ) => flag )
);

export const anyForcedPseudo = /:(hover|active|focus|focus-visible|focus-within)(?![\w-])/;

const negation = /:not\(/i;

export const forcedSelectorOf = ( selector: string, flags: ReadonlySet<ForcedFlag> = allFlags ) =>
	forcedPseudoClasses.reduce(
		( rewritten, [ pattern, flag ] ) =>
			flags.has( flag )
				? rewritten.replace( pattern, `[${forceAttribute}~="${flag}"]` )
				: rewritten,
		selector
	);

const withNegationsMapped = ( selector: string, map: ( argument: string ) => string ): string => {
	const negated = negation.exec( selector );
	if ( !negated ) return selector;
	const opening = negated.index + negated[0].length;
	const rest = selector.slice( opening );
	const { parts, separators } = splitAtTopLevel( rest, ( character ) => character === ")" );
	if ( separators.length === 0 ) return selector;
	const argument = parts[0] ?? "";
	return `${selector.slice( 0, opening )}${map( argument )})${
		withNegationsMapped( rest.slice( argument.length + 1 ), map )
	}`;
};

export const withNegatedStatesForced = ( selector: string, flags: ReadonlySet<ForcedFlag> ) =>
	withNegationsMapped( selector, ( argument ) => forcedSelectorOf( argument, flags ) );

const anyForcedPseudoEverywhere = new RegExp( anyForcedPseudo.source, "g" );

const forceMarker = `[${forceAttribute}~=`;

export const withNegatedStatesPinned = ( selector: string ) =>
	selector.includes( forceMarker )
		? selector
		: withNegationsMapped( selector, ( argument ) =>
			argument.replace(
				anyForcedPseudoEverywhere,
				( pseudoClass, flag: string ) =>
					`:is(${pseudoClass}, [${forceAttribute}~="${flag}"])`
			) );

export const negatesForcedState = ( selector: string ) =>
	withNegatedStatesForced( selector, allFlags ) !== selector;
