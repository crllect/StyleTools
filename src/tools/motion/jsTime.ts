import type { MotionState } from "../../shared/motion/timeScaleProtocol";
import { dispatchTimeScaleCommand } from "../../shared/motion/timeScaleProtocol";
import { sendRequest } from "../../shared/protocol";

export const createJsTime = ( initial: MotionState, wasHookedEarly: boolean ) => {
	let installed = wasHookedEarly;
	let enabled = initial.scripted;
	let scaleDates = initial.scaleDates;
	let rate = initial.rate;

	const install = async () => {
		installed ||= await sendRequest( { type: "installTimeScale" } ) === true;
		return installed;
	};

	const apply = async () => {
		if ( !enabled || ( !installed && rate === 1 ) ) return;
		if ( !await install() ) return;
		dispatchTimeScaleCommand( { kind: "scaleDates", enabled: scaleDates } );
		dispatchTimeScaleCommand( { kind: "rate", rate } );
	};

	const setRate = ( nextRate: number ) => {
		rate = nextRate;
		void apply();
	};

	const setEnabled = ( nextEnabled: boolean ) => {
		enabled = nextEnabled;
		if ( enabled ) void apply();
		else if ( installed ) dispatchTimeScaleCommand( { kind: "restore" } );
	};

	const setScaleDates = ( nextScaleDates: boolean ) => {
		scaleDates = nextScaleDates;
		void apply();
	};

	const step = ( milliseconds: number ) => {
		if ( enabled && installed ) dispatchTimeScaleCommand( { kind: "step", milliseconds } );
	};

	const restore = () => {
		rate = 1;
		if ( installed ) dispatchTimeScaleCommand( { kind: "restore" } );
	};

	return {
		setRate,
		setEnabled,
		setScaleDates,
		step,
		restore,
		getState: () => ( { scripted: enabled, scaleDates } )
	};
};
