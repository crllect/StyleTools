export type CaptureAnimation = {
	name: string;
	className: string;
	duration: number;
	delay: number;
	iterations: number | null;
	easing: string;
	easingSamples: number[];
	keyframes: string;
};

const secondsText = ( milliseconds: number ) =>
	`${Number( ( milliseconds / 1000 ).toFixed( 2 ) )}s`;

const iterationsText = ( iterations: number | null ) => {
	if ( iterations === null ) return " infinite";
	if ( iterations === 1 ) return "";
	return ` ${Number( iterations.toFixed( 2 ) )} times`;
};

export const animationTitleOf = ( { name, duration, delay, iterations }: CaptureAnimation ) =>
	`${name} - ${secondsText( duration )}${iterationsText( iterations )}${
		delay !== 0 ? ` after ${secondsText( delay )}` : ""
	}`;
