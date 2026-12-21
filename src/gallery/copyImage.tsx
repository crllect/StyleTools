import { Show, createSignal } from "solid-js";

export const CopyImage = ( props: { image?: string } ) => {
	const [ status, setStatus ] = createSignal( "" );
	const copy = async () => {
		const image = props.image;
		if ( !image ) return;
		try {
			const png = fetch( image ).then( ( response ) => response.blob() ).then(
				async ( blob ) => {
					const bitmap = await createImageBitmap( blob );
					const canvas = document.createElement( "canvas" );
					canvas.width = bitmap.width;
					canvas.height = bitmap.height;
					canvas.getContext( "2d" )!.drawImage( bitmap, 0, 0 );
					bitmap.close();
					return new Promise<Blob>( ( resolve, reject ) =>
						canvas.toBlob(
							( value ) =>
								value
									? resolve( value )
									: reject( new Error( "Image encoding failed" ) ),
							"image/png"
						)
					);
				}
			);
			await navigator.clipboard.write( [ new ClipboardItem( { "image/png": png } ) ] );
			setStatus( "Image copied" );
		} catch {
			setStatus( "Could not copy image - check clipboard permission" );
		}
	};
	return (
		<Show when={ props.image }>
			<div class="row">
				<button class="miniButton" onClick={ () => void copy() }>
					Copy image
				</button>
				<span role="status" class="muted small">
					{ status() }
				</span>
			</div>
		</Show>
	);
};
