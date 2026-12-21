import { For, Show, createMemo, createSignal } from "solid-js";
import type { FileInfo, SiteDataOperation } from "../../../shared/siteData";
import { WindowOutline } from "../ui/chrome";
import { ConfirmButton } from "../ui/controls";
import { Icon } from "../ui/icon";

type FileNode = {
	name: string;
	path: string;
	kind: FileInfo["kind"];
	size: number;
	children: FileNode[];
};

type Row = { node: FileNode; depth: number };

type Opened = { path: string; text: string | null; saved: string; size: number };

type Draft = { kind: "file" | "directory"; folder: string };

const parentOf = ( path: string ) => path.split( "/" ).slice( 0, -1 ).join( "/" );

const joinPath = ( folder: string, name: string ) => ( folder ? `${folder}/${name}` : name );

export const treeOf = ( files: FileInfo[] ): FileNode[] => {
	const nodes = new Map<string, FileNode>();
	const nodeAt = ( path: string, kind: FileInfo["kind"], size: number ): FileNode => {
		const existing = nodes.get( path );
		if ( existing ) return existing;
		const node = { name: path.split( "/" ).pop() ?? path, path, kind, size, children: [] };
		nodes.set( path, node );
		const parent = parentOf( path );
		if ( parent ) nodeAt( parent, "directory", 0 ).children.push( node );
		return node;
	};
	files.forEach( ( file ) => nodeAt( file.path.replace( /\/$/, "" ), file.kind, file.size ) );
	const sorted = ( list: FileNode[] ): FileNode[] =>
		[ ...list ]
			.sort( ( a, b ) =>
				a.kind === b.kind ? a.name.localeCompare( b.name ) : a.kind === "directory" ? -1 : 1
			)
			.map( ( node ) => ( { ...node, children: sorted( node.children ) } ) );
	return sorted( [ ...nodes.values() ].filter( ( node ) => !parentOf( node.path ) ) );
};

const rowsOf = ( nodes: FileNode[], open: Set<string>, depth = 0 ): Row[] =>
	nodes.flatMap( ( node ) => [
		{ node, depth },
		...( node.kind === "directory" && open.has( node.path )
			? rowsOf( node.children, open, depth + 1 )
			: [] )
	] );

const decodeText = ( base64: string ) => {
	const bytes = Uint8Array.from( atob( base64 ), ( character ) => character.charCodeAt( 0 ) );
	try {
		return new TextDecoder( "utf-8", { fatal: true } ).decode( bytes );
	} catch {
		return null;
	}
};

const encodeText = ( text: string ) => {
	let binary = "";
	for ( const byte of new TextEncoder().encode( text ) ) binary += String.fromCharCode( byte );
	return btoa( binary );
};

const sizeText = ( bytes: number ) =>
	bytes < 1024
		? `${bytes} B`
		: bytes < 1048576
		? `${( bytes / 1024 ).toFixed( 1 )} KB`
		: `${( bytes / 1048576 ).toFixed( 1 )} MB`;

export const FileTree = (
	props: {
		files: FileInfo[];
		run: ( operation: SiteDataOperation ) => Promise<unknown>;
		read: ( path: string ) => Promise<string | null>;
		download: ( path: string ) => void;
		upload: ( folder: string, files: FileList | null ) => Promise<void>;
	}
) => {
	const [ open, setOpen ] = createSignal( new Set<string>() );
	const [ selected, setSelected ] = createSignal<string | null>( null );
	const [ opened, setOpened ] = createSignal<Opened | null>( null );
	const [ draft, setDraft ] = createSignal<Draft | null>( null );
	const [ renaming, setRenaming ] = createSignal( false );
	const tree = createMemo( () => treeOf( props.files ) );
	const rows = () => rowsOf( tree(), open() );

	const selectedNode = () => rows().find( ( row ) => row.node.path === selected() )?.node ?? null;
	const targetFolder = () => {
		const node = selectedNode();
		if ( !node ) return "";
		return node.kind === "directory" ? node.path : parentOf( node.path );
	};

	const toggle = ( path: string ) => {
		const next = new Set( open() );
		if ( next.has( path ) ) next.delete( path );
		else next.add( path );
		setOpen( next );
	};

	const choose = async ( node: FileNode ) => {
		setSelected( node.path );
		setRenaming( false );
		if ( node.kind === "directory" ) {
			toggle( node.path );
			return;
		}
		const base64 = await props.read( node.path );
		const text = base64 === null ? null : decodeText( base64 );
		setOpened( { path: node.path, text, saved: text ?? "", size: node.size } );
	};

	const save = async () => {
		const current = opened();
		if ( current?.text == null ) return;
		await props.run( {
			kind: "writeFile",
			path: current.path,
			base64: encodeText( current.text )
		} );
		setOpened( { ...current, saved: current.text } );
	};

	const create = async ( name: string ) => {
		const current = draft();
		if ( !current || !name.trim() ) return;
		const path = joinPath( current.folder, name.trim() );
		await props.run(
			current.kind === "directory"
				? { kind: "makeDirectory", path }
				: { kind: "writeFile", path, base64: "" }
		);
		if ( current.folder ) setOpen( new Set( [ ...open(), current.folder ] ) );
		setDraft( null );
		setSelected( path );
	};

	const rename = async ( name: string ) => {
		const node = selectedNode();
		if ( !node || !name.trim() || name === node.name ) return setRenaming( false );
		await props.run( { kind: "renameEntry", path: node.path, name: name.trim() } );
		const path = joinPath( parentOf( node.path ), name.trim() );
		setRenaming( false );
		setSelected( path );
		const current = opened();
		if ( current?.path === node.path ) setOpened( { ...current, path } );
	};

	const remove = async ( node: FileNode ) => {
		await props.run( { kind: "deleteFile", path: node.path } );
		if ( opened()?.path.startsWith( node.path ) ) setOpened( null );
		setSelected( null );
	};

	const onNameKey = (
		event: KeyboardEvent & { currentTarget: HTMLInputElement },
		done: ( name: string ) => void,
		cancel: () => void
	) => {
		if ( event.key === "Enter" ) done( event.currentTarget.value );
		if ( event.key === "Escape" ) cancel();
	};

	return (
		<section class="group fileTreeWindow" aria-label="Origin private files">
			<div class="groupHeader">
				<h3 class="groupTitle">
					Origin private files{" "}
					<span class="muted">
						{ props.files.filter( ( file ) => file.kind === "file" ).length }
					</span>
				</h3>
				<div class="row">
					<button
						class="miniButton"
						onClick={ () => setDraft( { kind: "file", folder: targetFolder() } ) }
					>
						New file
					</button>
					<button
						class="miniButton"
						onClick={ () => setDraft( { kind: "directory", folder: targetFolder() } ) }
					>
						New folder
					</button>
					<label class="check">
						Upload
						<input
							type="file"
							aria-label="Upload a file"
							onChange={ ( event ) =>
								void props.upload( targetFolder(), event.currentTarget.files ) }
						/>
					</label>
				</div>
			</div>
			<Show when={ draft() }>
				{ ( current ) => (
					<div class="row">
						<span class="muted">
							{ current().folder ? `${current().folder}/` : "/" }
						</span>
						<input
							class="input grow"
							aria-label={ current().kind === "directory"
								? "Folder name"
								: "File name" }
							placeholder={ current().kind === "directory" ? "folder" : "file.txt" }
							ref={ ( input ) => queueMicrotask( () => input.focus() ) }
							onKeyDown={ ( event ) =>
								onNameKey(
									event,
									( name ) => void create( name ),
									() => setDraft( null )
								) }
						/>
						<button class="textButton" onClick={ () => setDraft( null ) }>
							Cancel
						</button>
					</div>
				) }
			</Show>
			<div class="fileTree" role="tree">
				<For
					each={ rows() }
					fallback={ 
						<p class="muted">
							No files yet.
						</p>
					 }
				>
					{ ( row ) => (
						<button
							class="listItem fileRow"
							role="treeitem"
							aria-selected={ selected() === row.node.path }
							aria-expanded={ row.node.kind === "directory"
								? open().has( row.node.path )
								: undefined }
							style={ { "--depth": row.depth } }
							onClick={ () => void choose( row.node ) }
						>
							<span class="fileChevron">
								<Show when={ row.node.kind === "directory" }>
									<Icon name="forward" />
								</Show>
							</span>
							<span class="fileName">
								{ row.node.name }
								{ row.node.kind === "directory" ? "/" : "" }
							</span>
							<Show when={ row.node.kind === "file" }>
								<span class="muted">
									{ sizeText( row.node.size ) }
								</span>
							</Show>
						</button>
					) }
				</For>
			</div>
			<Show when={ selectedNode() }>
				{ ( node ) => (
					<div class="fileEditor">
						<div class="row">
							<Show
								when={ renaming() }
								fallback={ 
									<code class="selector grow">
										{ node().path }
									</code>
								 }
							>
								<input
									class="input grow"
									aria-label="New name"
									value={ node().name }
									ref={ ( input ) => queueMicrotask( () => input.select() ) }
									onKeyDown={ ( event ) =>
										onNameKey(
											event,
											( name ) => void rename( name ),
											() => setRenaming( false )
										) }
								/>
							</Show>
							<Show
								when={ opened()?.path === node().path && opened()
											?.text !== null && opened()
											?.text !== opened()?.saved }
							>
								<button class="miniButton" onClick={ () => void save() }>
									Save
								</button>
							</Show>
							<button class="textButton" onClick={ () => setRenaming( !renaming() ) }>
								Rename
							</button>
							<Show when={ node().kind === "file" }>
								<button
									class="textButton"
									onClick={ () => props.download( node().path ) }
								>
									Download
								</button>
							</Show>
							<ConfirmButton
								class="textButton"
								label="Delete"
								confirm="Delete it? This can't be undone."
								yes="Yes, delete"
								onConfirm={ () => void remove( node() ) }
							/>
						</div>
						<Show
							when={ node().kind === "file" && opened()?.path === node().path
								? opened()
								: null }
						>
							{ ( file ) => (
								<Show
									when={ file().text !== null }
									fallback={ 
										<p class="muted">
											Binary file,{" "}
											{ sizeText( file().size ) }. Download it to look inside.
										</p>
									 }
								>
									<textarea
										class="scriptEditor"
										aria-label={ `Contents of ${file().path}` }
										spellcheck={ false }
										value={ file().text ?? "" }
										onInput={ ( event ) =>
											setOpened( {
												...file(),
												text: event.currentTarget.value
											} ) }
										onKeyDown={ ( event ) => {
											if (
												( event.metaKey || event.ctrlKey )
												&& event.key === "s"
											) {
												event.preventDefault();
												void save();
											}
										} }
									/>
								</Show>
							) }
						</Show>
					</div>
				) }
			</Show>
			<WindowOutline />
		</section>
	);
};
