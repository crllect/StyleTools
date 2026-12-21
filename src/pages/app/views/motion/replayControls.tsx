import type { JSX } from "solid-js";
import { For, Show, createSignal } from "solid-js";
import type { ReplayState } from "../../../../shared/motion/motion";
import { Control, Segmented, Settings } from "../../ui/controls";
import { Icon } from "../../ui/icon";
import { DraggableRange } from "./motionView";

type Marker = { time: number; label: string; kind: "input" | "frame" };

const replaySpeeds = [ 0.25, 0.5, 1 ];

const seconds = ( milliseconds: number ) => `${( milliseconds / 1000 ).toFixed( 2 )} s`;

export const ReplayControls = (
	props: {
		recording: ReplayState;
		slowFrames: { start: number; duration: number }[];
		seek: ( time: number ) => void;
		play: ( direction: -1 | 0 | 1, speed: number ) => void;
		children?: JSX.Element;
	}
) => {
	const recording = () => props.recording;
	const [ speed, setSpeed ] = createSignal( 1 );
	const playing = () => recording().direction;
	const play = ( direction: -1 | 0 | 1 ) => props.play( direction, speed() );
	const markers = (): Marker[] => [
		...recording().markers.map( ( marker ): Marker => ( {
			time: marker.time,
			label: `${marker.kind} at ${seconds( marker.time )}`,
			kind: "input"
		} ) ),
		...props.slowFrames.map( ( frame ): Marker => ( {
			time: frame.start,
			label: `${Math.round( frame.duration )} ms frame at ${seconds( frame.start )}`,
			kind: "frame"
		} ) )
	];
	return (
		<Settings title="Replay" label="Replay">
			<Control label="Position">
				<div class="recordingTrack">
					<div class="recordingMarkers">
						<For each={ markers() }>
							{ ( marker ) => (
								<span
									class="recordingMarker"
									data-kind={ marker.kind }
									title={ marker.label }
									style={ {
										left: `${
											( marker.time / Math.max( recording().duration, 1 ) )
											* 100
										}%`
									} }
								/>
							) }
						</For>
					</div>
					<DraggableRange
						label="Recording position"
						min={ 0 }
						max={ recording().duration }
						step={ 1 }
						value={ recording().position }
						onInput={ props.seek }
					/>
				</div>
				<span class="small">
					{ seconds( recording().position ) } / { seconds( recording().duration ) }
				</span>
			</Control>
			<Control label="Play">
				<div class="row wrap">
					<button
						class="miniButton"
						aria-pressed={ playing() === -1 }
						onClick={ () => play( playing() === -1 ? 0 : -1 ) }
					>
						<Icon name="back" />
						Back
					</button>
					<button
						class="miniButton"
						aria-pressed={ playing() === 1 }
						onClick={ () => play( playing() === 1 ? 0 : 1 ) }
					>
						Forward
						<Icon name="forward" />
					</button>
					<Segmented
						ariaLabel="Replay speed"
						options={ replaySpeeds }
						value={ speed() }
						label={ ( option ) => `${option}×` }
						onPick={ ( option ) => {
							setSpeed( option );
							if ( playing() !== 0 ) props.play( playing(), option );
						} }
					/>
				</div>
			</Control>
			<div class="row">
				{ props.children }
				<Show when={ recording().changes > 0 }>
					<span class="muted small">
						{ recording().changes } DOM changes
					</span>
				</Show>
			</div>
		</Settings>
	);
};
