import { isRecord } from "./persistenceProtocol";

const maxTextLength = 2000;

export const isFiniteNumber = ( value: unknown ): value is number =>
	typeof value === "number" && Number.isFinite( value );

export const isShortText = ( value: unknown ): value is string =>
	typeof value === "string" && value.length <= maxTextLength;

export const isTextList = ( value: unknown, maxLength: number ): value is string[] =>
	Array.isArray( value ) && value.length <= maxLength && value.every( isShortText );

export const isOneOf = <Option extends string>(
	options: readonly Option[],
	value: unknown
): value is Option => options.some( ( option ) => option === value );

export const hasNumbers = ( value: unknown, keys: string[] ): value is Record<string, number> =>
	isRecord( value ) && keys.every( ( key ) => isFiniteNumber( value[key] ) );
