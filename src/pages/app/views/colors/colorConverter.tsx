import type { Accessor } from "solid-js";
import { For, createEffect, createMemo, createResource, createSignal, on } from "solid-js";
import { parseCssColor } from "../../../../core/color/cssColor";
import type { ColorFormat } from "../../../../shared/preferences";
import { colorFormats } from "../../../../shared/preferences";
import { formatEvery } from "../../engineColors";
import { Control, Settings } from "../../ui/controls";
import { ValueField } from "../../ui/valueField";
import { createCopyNote } from "./pickerParts";

type Source = { format: ColorFormat; text: string };

export const ColorConverter = (
	props: { picked: Accessor<string | null>; preferred: Accessor<ColorFormat> }
) => {
	const note = createCopyNote();
	const [ source, setSource ] = createSignal<Source>( {
		format: "hex",
		text: props.picked() ?? ""
	} );
	createEffect( on( props.picked, ( color ) => {
		if ( color ) setSource( { format: "hex", text: color } );
	}, { defer: true } ) );
	const parsed = createMemo( () => {
		const text = source().text.trim();
		return text ? parseCssColor( text ) : null;
	} );
	const [ formats ] = createResource( parsed, formatEvery );
	const ordered = () => [
		props.preferred(),
		...colorFormats.filter( ( format ) => format !== props.preferred() )
	];
	const valueOf = ( format: ColorFormat ) =>
		source().format === format ? source().text : formats.latest?.[format] ?? "";
	const isInvalid = ( format: ColorFormat ) =>
		source().format === format && source().text.trim() !== "" && parsed() === null;
	const write = ( format: ColorFormat ) => ( text: string ) => setSource( { format, text } );
	return (
		<Settings title="Convert">
			<For each={ ordered() }>
				{ ( format ) => (
					<Control
						label={ note.copied() && note.copied() === valueOf( format )
							? "Copied"
							: format }
					>
						<span class="row converterRow">
							<ValueField
								value={ valueOf( format ) }
								swatch={ parsed() && formats.latest ? formats.latest.hex : null }
								label={ `Color as ${format}` }
								title={ isInvalid( format ) ? "Not a color" : undefined }
								placeholder={ format === props.preferred()
									? "Any CSS color"
									: undefined }
								onType={ write( format ) }
								onSet={ write( format ) }
							/>
							<button
								class="textButton"
								disabled={ !valueOf( format ) || isInvalid( format ) }
								title={ `Copy ${valueOf( format )}` }
								onClick={ () => void note.copy( valueOf( format ) ) }
							>
								Copy
							</button>
						</span>
					</Control>
				) }
			</For>
		</Settings>
	);
};
