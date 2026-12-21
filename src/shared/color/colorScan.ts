import { isRecord } from "../persistenceProtocol";
import { isFiniteNumber, isShortText } from "../validate";
import type { Rgb } from "./colorProtocol";

export type ColorUse = { hex: string; rgb: Rgb; text: number; background: number; border: number };

export type TextPair = { text: string; background: string; characters: number; sample: string };

export type ColorScan = { colors: ColorUse[]; pairs: TextPair[]; elements: number };

const maxColors = 5000;
const maxPairs = 5000;
const hexPattern = /^#[0-9a-fA-F]{6,8}$/;

const isHex = ( value: unknown ): value is string =>
	typeof value === "string" && hexPattern.test( value );

const isColorUse = ( value: unknown ): value is ColorUse =>
	isRecord( value )
	&& isHex( value.hex )
	&& Array.isArray( value.rgb )
	&& value.rgb.length === 3
	&& value.rgb.every( isFiniteNumber )
	&& [ value.text, value.background, value.border ].every( isFiniteNumber );

const isTextPair = ( value: unknown ): value is TextPair =>
	isRecord( value )
	&& isHex( value.text )
	&& isHex( value.background )
	&& isFiniteNumber( value.characters )
	&& isShortText( value.sample );

export const isColorScan = ( value: unknown ): value is ColorScan =>
	isRecord( value )
	&& Array.isArray( value.colors )
	&& value.colors.length <= maxColors
	&& value.colors.every( isColorUse )
	&& Array.isArray( value.pairs )
	&& value.pairs.length <= maxPairs
	&& value.pairs.every( isTextPair )
	&& Number.isSafeInteger( value.elements );
