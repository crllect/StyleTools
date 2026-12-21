const curveWidth = 150;
const curveHeight = 90;
const overshootRoom = 0.2;
const plotHeight = curveHeight / ( 1 + overshootRoom * 2 );
const curveViewBox = `0 0 ${curveWidth} ${curveHeight}`;

const yOfProgress = ( progress: number ) =>
	curveHeight - overshootRoom * plotHeight - progress * plotHeight;

const xOfSample = ( index: number, count: number ) =>
	( index / Math.max( count - 1, 1 ) ) * curveWidth;

const pointText = ( x: number, y: number ) => `${x.toFixed( 1 )},${y.toFixed( 1 )}`;

export const curvePoints = ( samples: number[] ) =>
	samples
		.map( ( progress, index ) =>
			pointText( xOfSample( index, samples.length ), yOfProgress( progress ) )
		)
		.join( " " );

export const EasingCurve = ( props: { samples: number[] } ) => {
	const points = () => curvePoints( props.samples );
	return (
		<svg class="easingCurve" viewBox={ curveViewBox } aria-label="Easing curve">
			<rect
				class="easingFrame"
				x="0.5"
				y={ yOfProgress( 1 ) }
				width={ curveWidth - 1 }
				height={ plotHeight }
			/>
			<polyline class="easingLine" points={ points() } />
		</svg>
	);
};
