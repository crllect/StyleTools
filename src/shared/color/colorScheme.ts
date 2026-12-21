import { isOneOf } from "../validate";

export const colorSchemes = [ "light", "dark" ] as const;

export type ColorScheme = typeof colorSchemes[number];

export const colorSchemeEventName = "st-color-scheme";

export const schemeStylesChangedEventName = "st-scheme-styles";

const featurePattern = /\(\s*prefers-color-scheme\s*:\s*(light|dark)\s*\)/gi;
const alwaysTrue = "(width >= 0)";
const alwaysFalse = "(width < 0)";

export const isColorScheme = ( value: unknown ): value is ColorScheme =>
	isOneOf( colorSchemes, value );

export const mentionsColorScheme = ( query: string ) => /prefers-color-scheme/i.test( query );

export const forcedQueryOf = ( query: string, forced: ColorScheme ) =>
	query.replace(
		featurePattern,
		( _feature, value: string ) => value.toLowerCase() === forced ? alwaysTrue : alwaysFalse
	);

export const oppositeOf = ( scheme: ColorScheme ): ColorScheme =>
	scheme === "dark" ? "light" : "dark";
