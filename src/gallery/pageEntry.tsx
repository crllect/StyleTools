import { For, Show, createResource, onCleanup, onMount } from "solid-js";
import type { LibraryEntry } from "../library/model";
import { assetRefOf, readEntryFile, readPageDocument } from "../library/store";
import { WindowOutline } from "../pages/app/ui/chrome";
import { Field, Group } from "../pages/app/ui/fields";
import { createCopyNote } from "../pages/app/views/colors/pickerParts";
import { AnimationsWindow, SvgsWindow } from "../pages/app/views/componentParts";
import type { PageAsset, PaletteColor, StoredPage, Viewport } from "../shared/capture/pageCapture";

const sizeText = ( bytes: number ) =>
	bytes < 1024 * 1024
		? `${Math.max( 1, Math.round( bytes / 1024 ) )} KB`
		: `${( bytes / 1024 / 1024 ).toFixed( 1 )} MB`;

const sheetsText = ( count: number ) =>
	count === 1 ? "1 style sheet couldn't be read" : `${count} style sheets couldn't be read`;

const missingText = ( count: number ) =>
	count === 1 ? "1 asset couldn't be saved" : `${count} assets couldn't be saved`;

const screenshotText = ( { screenshot, screenshotHeight, size }: StoredPage ) => {
	if ( !screenshot ) return "None";
	return screenshotHeight >= size.height - 1
		? "Full page"
		: `Top ${screenshotHeight}px of ${size.height}px`;
};

export const downloadFile = ( fileName: string, content: Blob ) => {
	const link = document.createElement( "a" );
	link.href = URL.createObjectURL( content );
	link.download = fileName;
	link.click();
	setTimeout( () => URL.revokeObjectURL( link.href ), 1000 );
};

export const ScaledSnapshot = (
	props: { html: string; viewport: Viewport; title: string; class?: string }
) => {
	let stage: HTMLDivElement | undefined;
	let frame: HTMLIFrameElement | undefined;
	const fit = () => {
		if ( !stage || !frame || stage.clientWidth === 0 ) return;
		const scale = Math.min( 1, stage.clientWidth / props.viewport.width );
		frame.style.transform = `scale(${scale})`;
		stage.style.height = `${props.viewport.height * scale}px`;
	};
	onMount( () => {
		const observer = new ResizeObserver( fit );
		if ( stage ) observer.observe( stage );
		onCleanup( () => observer.disconnect() );
	} );
	return (
		<div
			ref={ stage }
			class={ `snapshotStage ${props.class ?? ""}` }
			style={ { "max-width": `${props.viewport.width}px` } }
		>
			<iframe
				ref={ frame }
				class="snapshotFrame"
				sandbox=""
				title={ props.title }
				style={ {
					width: `${props.viewport.width}px`,
					height: `${props.viewport.height}px`
				} }
				srcdoc={ props.html }
				onLoad={ fit }
			/>
		</div>
	);
};

const SnapshotWindow = ( props: { entry: LibraryEntry; page: StoredPage } ) => {
	const [ html ] = createResource(
		() => props.entry,
		( entry ) => readPageDocument( entry, props.page )
	);
	return (
		<section class="group" aria-label="Page">
			<h3 class="groupTitle">
				Page
			</h3>
			<Show
				when={ html() }
				fallback={ 
					<Show when={ html.state === "ready" }>
						<p class="muted">
							This page can't be read.
						</p>
					</Show>
				 }
			>
				{ ( document ) => (
					<ScaledSnapshot
						html={ document() }
						viewport={ props.page.viewport }
						title={ props.entry.name }
					/>
				) }
			</Show>
			<Show when={ props.page.unreadableSheets.length > 0 }>
				<p class="muted small" title={ props.page.unreadableSheets.join( "\n" ) }>
					{ sheetsText( props.page.unreadableSheets.length ) }
				</p>
			</Show>
			<Show when={ props.page.missingAssets > 0 }>
				<p class="muted small">
					{ missingText( props.page.missingAssets ) }
				</p>
			</Show>
			<WindowOutline />
		</section>
	);
};

const DetailsWindow = ( props: { page: StoredPage } ) => (
	<Group title="Details">
		<Field label="Build">
			{ props.page.label || props.page.build || "No label" }
		</Field>
		<Field label="Viewport">
			{ `${props.page.viewport.width} x ${props.page.viewport.height}` }
		</Field>
		<Field label="Page">
			{ `${props.page.size.width} x ${props.page.size.height}` }
		</Field>
		<Field label="Screenshot">
			{ screenshotText( props.page ) }
		</Field>
		<Field label="Scroll">
			{ `${Math.round( props.page.viewport.scrollX )}, ${
				Math.round( props.page.viewport.scrollY )
			}` }
		</Field>
		<Field label="Profile">
			{ props.page.profile ? "Attached" : "None" }
		</Field>
	</Group>
);

const PaletteSwatch = ( props: { color: PaletteColor; onCopy: ( hex: string ) => void } ) => (
	<button
		class="listItem paletteRow"
		title={ `Copy ${props.color.hex}` }
		onClick={ () => props.onCopy( props.color.hex ) }
	>
		<span class="swatch" style={ { background: props.color.hex } } />
		<span class="paletteHex">
			{ props.color.hex }
		</span>
		<span class="muted">
			{ `${Math.max( 1, Math.round( props.color.share * 100 ) )}%` }
		</span>
	</button>
);

const PaletteWindow = ( props: { palette: PaletteColor[] } ) => {
	const note = createCopyNote();
	return (
		<Show when={ props.palette.length > 0 }>
			<section class="group" aria-label="Palette">
				<h3 class="groupTitle">
					Palette{" "}
					<span class="muted">
						{ note.copied() ? `Copied ${note.copied()}` : props.palette.length }
					</span>
				</h3>
				<div class="list">
					<For each={ props.palette }>
						{ ( color ) => (
							<PaletteSwatch
								color={ color }
								onCopy={ ( hex ) => void note.copy( hex ) }
							/>
						) }
					</For>
				</div>
				<WindowOutline />
			</section>
		</Show>
	);
};

const AssetLine = ( props: { entry: LibraryEntry; asset: PageAsset } ) => {
	const save = async () => {
		const file = await readEntryFile( props.entry, assetRefOf( props.asset ) );
		if ( file ) downloadFile( props.asset.name, file );
	};
	return (
		<Field label={ props.asset.name } hint={ props.asset.url }>
			{ `${props.asset.type.split( "/" )[0]} - ${sizeText( props.asset.size )} ` }
			<button class="miniButton" onClick={ () => void save() }>
				Save
			</button>
		</Field>
	);
};

const AssetsWindow = ( props: { entry: LibraryEntry; assets: PageAsset[] } ) => (
	<Show when={ props.assets.length > 0 }>
		<Group title="Assets">
			<For
				each={ props
					.assets }
			>
				{ ( asset ) => (
					<AssetLine entry={ props.entry } asset={ asset } />
				) }
			</For>
		</Group>
	</Show>
);

export const PageWindows = ( props: { entry: LibraryEntry; page: StoredPage } ) => (
	<>
		<SnapshotWindow entry={ props.entry } page={ props.page } />
		<DetailsWindow page={ props.page } />
		<PaletteWindow palette={ props.page.palette } />
		<SvgsWindow svgs={ props.page.svgs } />
		<AnimationsWindow animations={ props.page.animations } />
		<AssetsWindow entry={ props.entry } assets={ props.page.assets } />
	</>
);
