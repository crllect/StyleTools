import { dispatchTimeScaleCommand } from "../../shared/motion/timeScaleProtocol";
import { sendRequest } from "../../shared/protocol";
import type { StatePins } from "../styles/statePins";

export const createPageFreeze = ( pins: StatePins, wasHookedEarly: boolean ) => {
	let installed = wasHookedEarly;
	let frozen = false;

	const install = async () => {
		installed ||= await sendRequest( { type: "installTimeScale" } ) === true;
		return installed;
	};

	const set = async ( next: boolean ) => {
		if ( next === frozen ) return;
		frozen = next;
		void ( next ? pins.freeze() : pins.unfreeze() );
		if ( next ) await install();
		if ( installed && frozen === next ) {
			dispatchTimeScaleCommand( { kind: "freeze", frozen: next } );
		}
	};

	return { set, isFrozen: () => frozen };
};
