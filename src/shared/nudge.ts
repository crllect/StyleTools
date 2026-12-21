import { roundTo } from "../core/elements/units";

const firstNumber = /-?\d*\.?\d+/;
const stepByKey: Record<string, number> = { ArrowUp: 1, ArrowDown: -1 };

const stepSizeOf = ( event: KeyboardEvent ) => {
	if ( event.shiftKey ) return 10;
	if ( event.altKey ) return 0.1;
	return 1;
};

export const nudgeFirstNumber = ( value: string, event: KeyboardEvent ) => {
	const direction = stepByKey[event.key];
	if ( direction === undefined || !firstNumber.test( value ) ) return null;
	return value.replace(
		firstNumber,
		( number ) => String( roundTo( Number( number ) + direction * stepSizeOf( event ), 4 ) )
	);
};
