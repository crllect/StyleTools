import type { CaptureAnimation } from "../../../shared/capture/captureAnimations";
import type { PaletteColor } from "../../../shared/capture/pageCapture";
import type { ColorScan } from "../../../shared/color/colorScan";
import { easingOf, iterationDurationOf, keyframesCssOf, readableNameOf, targetNameOf } from "../../../tools/motion/animationInfo";
import { safelySampleEasing } from "../../../tools/motion/easingPreview";
import { pageAnimations } from "../../page/pageMotion";

const maxPaletteColors = 48;
const minimumShare = 0.001;
const maxPageAnimations = 100;
const roles = [ "text", "background", "border" ] as const;

export const paletteOf = ( { colors }: ColorScan ): PaletteColor[] => {
	const totals = roles.map( ( role ) =>
		colors.reduce( ( total, color ) => total + color[role], 0 )
	);
	const counted = roles.filter( ( _role, index ) => ( totals[index] ?? 0 ) > 0 ).length || 1;
	return colors
		.map( ( color ) => ( {
			hex: color.hex,
			share: roles.reduce( ( total, role, index ) => {
				const roleTotal = totals[index] ?? 0;
				return roleTotal > 0 ? total + color[role] / roleTotal : total;
			}, 0 ) / counted
		} ) )
		.filter( ( { share } ) => share >= minimumShare )
		.sort( ( first, second ) => second.share - first.share )
		.slice( 0, maxPaletteColors );
};

const slugOf = ( text: string ) =>
	text.toLowerCase().replace( /[^a-z\d]+/g, "-" ).replace( /^-|-$/g, "" ) || "animation";

const iterationsOf = ( animation: Animation ) => {
	const iterations = animation.effect?.getTiming().iterations ?? 1;
	return iterations === Infinity ? null : Number( iterations );
};

export const pageAnimationsOf = (): CaptureAnimation[] => {
	const seen = new Set<string>();
	return pageAnimations()
		.filter( ( animation ) =>
			!( animation instanceof CSSTransition ) && animation.effect instanceof KeyframeEffect
		)
		.flatMap( ( animation ) => {
			const name = animation instanceof CSSAnimation
				? animation.animationName
				: slugOf( readableNameOf( animation ) );
			if ( seen.has( name ) ) return [];
			seen.add( name );
			const easing = easingOf( animation );
			return [ {
				name,
				className: targetNameOf( animation ),
				duration: iterationDurationOf( animation ),
				delay: animation.effect?.getTiming().delay ?? 0,
				iterations: iterationsOf( animation ),
				easing,
				easingSamples: safelySampleEasing( easing ),
				keyframes: keyframesCssOf( animation, name )
			} ];
		} )
		.slice( 0, maxPageAnimations );
};
