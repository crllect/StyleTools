import type { JSX } from "solid-js";
import { Show, createSignal } from "solid-js";
import { runIdOf, saveRun } from "../library/archive";
import type { LibraryEntry } from "../library/model";
import { readEntries, readEntry } from "../library/store";
import { Check, Control } from "../pages/app/ui/controls";
import { optimized } from "../pages/app/views/componentParts";
import { exportTokens } from "../shared/tokens/tokenExport";
import type { ZipEntry } from "../shared/zip";
import { zipOf } from "../shared/zip";
import { bundleFilesOf } from "./codeBundle";
import { handoffOf } from "./handoff";
import { downloadFile } from "./pageEntry";
import { specOf } from "./spec";
import { imageFilesOf } from "./stateImages";

const failedMs = 2000;
const savedNoteMs = 4000;

const zipBlobOf = async ( files: ZipEntry[] ) =>
	new Blob( [ await zipOf( files ) as Uint8Array<ArrayBuffer> ], { type: "application/zip" } );

const ExportButton = ( props: { label: string; run: () => Promise<void> } ) => {
	let button!: HTMLButtonElement;
	const [ status, setStatus ] = createSignal<"idle" | "busy" | "failed">( "idle" );
	const [ heldWidth, setHeldWidth ] = createSignal<string>();
	const settle = ( next: "idle" | "failed" ) => {
		setStatus( next );
		if ( next === "idle" ) setHeldWidth( undefined );
	};
	const start = async () => {
		if ( status() === "busy" ) return;
		setHeldWidth( `${button.getBoundingClientRect().width}px` );
		setStatus( "busy" );
		try {
			await props.run();
			settle( "idle" );
		} catch ( error ) {
			console.error( error );
			settle( "failed" );
			setTimeout( () => settle( "idle" ), failedMs );
		}
	};
	const text = () => {
		if ( status() === "busy" ) return "Exporting";
		if ( status() === "failed" ) return "Export failed";
		return props.label;
	};
	return (
		<button
			ref={ button }
			class="textButton"
			style={ { "min-width": heldWidth() } }
			aria-busy={ status() === "busy" }
			onClick={ () => void start() }
		>
			{ text() }
		</button>
	);
};

export const ExportActions = (
	props: { site: string; entries: LibraryEntry[]; children: JSX.Element }
) => {
	const [ withBackdrop, setWithBackdrop ] = createSignal( false );
	const [ savedNote, setSavedNote ] = createSignal<string>();
	let savedNoteTimer: ReturnType<typeof setTimeout> | undefined;
	const noteSaved = ( note: string ) => {
		clearTimeout( savedNoteTimer );
		setSavedNote( note );
		savedNoteTimer = setTimeout( () => setSavedNote( undefined ), savedNoteMs );
	};
	const components = () => props.entries.filter( ( entry ) => entry.kind === "component" );
	const tokenEntry = () => props.entries.find( ( entry ) => entry.kind === "tokens" );
	const handedOff = () =>
		readEntries(
			props.entries.filter( ( entry ) =>
				entry.kind === "component" || entry.kind === "tokens"
			)
		);
	const spec = async () => specOf( props.site, await readEntries( props.entries ) );
	const saveToArchive = async () => {
		const createdAt = Date.now();
		await saveRun( props.site, {
			id: runIdOf( createdAt ),
			url: props.entries[0]?.sourceUrl ?? "",
			title: props.entries[0]?.sourceTitle ?? props.site,
			label: "spec",
			createdAt,
			kind: "rip"
		}, { "report.html": await spec() } );
	};
	const downloadSpec = async () =>
		downloadFile(
			`${props.site}-spec.html`,
			new Blob( [ await spec() ], { type: "text/html" } )
		);
	const downloadMarkdown = async () =>
		downloadFile(
			`${props.site}-handoff.md`,
			new Blob( [
				handoffOf( props.site, await handedOff(), {
					optimized: optimized(),
					date: new Date()
				} )
			], { type: "text/markdown" } )
		);
	const downloadCode = async () =>
		downloadFile(
			`${props.site}-components.zip`,
			await zipBlobOf( bundleFilesOf( await handedOff(), { optimized: optimized() } ) )
		);
	const downloadTokens = async () => {
		const entry = tokenEntry();
		const tokens = entry ? ( await readEntry( entry ) )?.tokens ?? [] : [];
		downloadFile(
			`${props.site}-tokens.json`,
			new Blob( [ exportTokens( tokens, "w3c" ) ], { type: "application/json" } )
		);
	};
	const downloadImages = async () => {
		const files = await imageFilesOf( await readEntries( components() ), {
			optimized: optimized(),
			withBackdrop: withBackdrop()
		} );
		downloadFile( `${props.site}-images.zip`, await zipBlobOf( files ) );
		noteSaved( `Saved ${files.length} images` );
	};
	return (
		<>
			<div class="actions">
				<button
					class="textButton"
					onClick={ () => location.hash = `spec/${encodeURIComponent( props.site )}` }
				>
					Open spec
				</button>
				<ExportButton label="Download spec" run={ downloadSpec } />
				<Show when={ components().length > 0 || tokenEntry() }>
					<ExportButton label="Download Markdown" run={ downloadMarkdown } />
				</Show>
				<Show when={ components().length > 0 }>
					<ExportButton label="Download code" run={ downloadCode } />
				</Show>
				<Show when={ tokenEntry() }>
					<ExportButton label="Tokens JSON" run={ downloadTokens } />
				</Show>
				<Show when={ components().length > 0 }>
					<ExportButton
						label={ `Component images ${components().length}` }
						run={ downloadImages }
					/>
				</Show>
				<ExportButton label="Save to archive" run={ saveToArchive } />
				{ props.children }
			</div>
			<Show when={ components().length > 0 }>
				<Control label="Images">
					<Check
						label="Page background"
						checked={ withBackdrop() }
						onChange={ setWithBackdrop }
					/>
					<span class="muted" aria-live="polite">
						{ savedNote() }
					</span>
				</Control>
			</Show>
		</>
	);
};
