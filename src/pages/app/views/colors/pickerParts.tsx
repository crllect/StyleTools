import type { Accessor } from "solid-js";
import { For, Show, createMemo, createResource, createSignal, onCleanup } from "solid-js";
import { rgbOfHex, toHex } from "../../../../core/color/cssColor";
import type { Rgb } from "../../../../shared/color/colorProtocol";
import { readPickedColors, watchPickedColors } from "../../../../shared/color/pickedColors";
import type { ColorFormat } from "../../../../shared/preferences";
import { colorFormats, loupeRadii, loupeZooms, shiftPrecisions } from "../../../../shared/preferences";
import type { ColorFormatSession } from "../../colorFormatSession";
import { formatColors } from "../../engineColors";
import type { PreferenceStore } from "../../preferences";
import { WindowOutline } from "../../ui/chrome";
import { Control, Segmented, Settings } from "../../ui/controls";

const copiedNoteMs = 900;

export const createCopyNote = () => {
	const [ copied, setCopied ] = createSignal( "" );
	let timer: ReturnType<typeof setTimeout> | undefined;
	onCleanup( () => clearTimeout( timer ) );
	const copy = async ( text: string ) => {
		await navigator.clipboard.writeText( text );
		clearTimeout( timer );
		setCopied( text );
		timer = setTimeout( () => setCopied( "" ), copiedNoteMs );
	};
	return { copied, copy };
};

export const createColorLabels = ( colors: Accessor<Rgb[]>, format: Accessor<ColorFormat> ) => {
	const [ labels ] = createResource(
		() => ( { colors: colors(), format: format() } ),
		async ( request ) => ( {
			colors: request.colors,
			texts: await formatColors( request.colors, request.format )
		} )
	);
	return ( index: number ) => {
		const color = colors()[index];
		const fallback = color ? toHex( color ) : "";
		const current = labels.latest;
		return current?.colors === colors() ? current.texts[index] ?? fallback : fallback;
	};
};

export const createPickedColors = () => {
	const [ picked, setPicked ] = createSignal<string[]>( [] );
	void readPickedColors().then( setPicked );
	onCleanup( watchPickedColors( setPicked ) );
	return picked;
};

export const RecentColors = ( props: { picked: string[]; format: ColorFormat } ) => {
	const note = createCopyNote();
	const colors = createMemo( () => props.picked.map( ( hex ) => rgbOfHex( hex ) ) );
	const labelAt = createColorLabels( colors, () => props.format );
	return (
		<Show when={ props.picked.length > 0 }>
			<section class="group" aria-label="Recent colors">
				<h3 class="groupTitle">
					Recent{" "}
					<span class="muted">
						{ note.copied() ? `Copied ${note.copied()}` : props.picked.length }
					</span>
				</h3>
				<div class="list">
					<For each={ props.picked }>
						{ ( hex, index ) => (
							<button
								class="listItem paletteRow"
								title={ `Copy ${labelAt( index() )}` }
								onClick={ () => void note.copy( labelAt( index() ) ) }
							>
								<span class="swatch" style={ { background: hex } } />
								<span class="paletteHex">
									{ labelAt( index() ) }
								</span>
							</button>
						) }
					</For>
				</div>
				<WindowOutline />
			</section>
		</Show>
	);
};

const magnifierLabel = ( radius: number ) => `${radius * 2 + 1} px`;

export const PickerSettings = (
	props: { store: PreferenceStore; colorFormat: ColorFormatSession }
) => {
	const preferences = () => props.store.preferences();
	return (
		<Settings title="Picker">
			<Control label="Magnifier">
				<Segmented
					ariaLabel="Magnifier size"
					options={ loupeRadii }
					value={ preferences().loupeRadius }
					label={ magnifierLabel }
					title={ ( radius ) => `Show ${magnifierLabel( radius )} around the pointer` }
					onPick={ ( radius ) => props.store.set( "loupeRadius", radius ) }
				/>
			</Control>
			<Control label="Zoom">
				<Segmented
					ariaLabel="Zoom"
					options={ loupeZooms }
					value={ preferences().loupeZoom }
					label={ ( zoom ) => `${zoom}×` }
					onPick={ ( zoom ) => props.store.set( "loupeZoom", zoom ) }
				/>
			</Control>
			<Control label="Shift speed">
				<Segmented
					ariaLabel="Pointer speed while Shift is held"
					options={ shiftPrecisions }
					value={ preferences().shiftPrecision }
					label={ ( speed ) => `1/${Math.round( 1 / speed )}` }
					title={ () => "Holding Shift moves the magnifier this much slower" }
					onPick={ ( speed ) => props.store.set( "shiftPrecision", speed ) }
				/>
			</Control>
			<Control label="Format">
				<Segmented
					ariaLabel="Color format"
					options={ colorFormats }
					value={ props.colorFormat.format() }
					label={ ( format ) => format }
					title={ () => "This session only, not saved" }
					onPick={ ( format ) => props.colorFormat.choose( format ) }
				/>
			</Control>
		</Settings>
	);
};
