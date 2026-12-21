import type { JSX } from "solid-js";
import { For, Show, createResource, createSignal } from "solid-js";
import { sendRequest } from "../../../shared/protocol";
import type { CookieInfo, KeyValue, SiteData, SiteDataOperation, StorageArea } from "../../../shared/siteData";
import { WindowOutline } from "../ui/chrome";
import { ConfirmButton } from "../ui/controls";
import { FileTree } from "./fileTree";

const sizeText = ( bytes: number ) => {
	if ( bytes < 1024 ) return `${bytes} B`;
	if ( bytes < 1024 ** 2 ) return `${( bytes / 1024 ).toFixed( 1 )} KB`;
	if ( bytes < 1024 ** 3 ) return `${( bytes / 1024 ** 2 ).toFixed( 1 )} MB`;
	return `${( bytes / 1024 ** 3 ).toFixed( 1 )} GB`;
};

const download = ( fileName: string, base64: string ) => {
	const link = document.createElement( "a" );
	link.href = `data:application/octet-stream;base64,${base64}`;
	link.download = fileName.split( "/" ).at( -1 ) ?? "file";
	link.click();
};

const fileAsBase64 = async ( file: File ) => {
	const bytes = new Uint8Array( await file.arrayBuffer() );
	let binary = "";
	for ( const byte of bytes ) binary += String.fromCharCode( byte );
	return btoa( binary );
};

const Section = ( props: { title: string; count: number; children: JSX.Element } ) => (
	<section
		class="group"
		aria-label={ props.title }
	>
		<h3 class="groupTitle">
			{ props.title }{" "}
			<span class="muted">
				{ props.count }
			</span>
		</h3>
		{ props.children }
		<WindowOutline />
	</section>
);

const StorageTable = (
	props: {
		area: StorageArea;
		items: KeyValue[];
		run: ( operation: SiteDataOperation ) => void;
	}
) => {
	const [ newKey, setNewKey ] = createSignal( "" );
	const [ newValue, setNewValue ] = createSignal( "" );
	return (
		<>
			<Show when={ props.items.length > 0 }>
				<table class="dataTable">
					<tbody>
						<For each={ props.items }>
							{ ( item ) => (
								<tr>
									<td>
										{ item.key }
									</td>
									<td>
										<input
											class="input"
											aria-label={ `${props.area} ${item.key}` }
											value={ item.value }
											onChange={ ( event ) =>
												props.run( {
													kind: "setItem",
													area: props.area,
													key: item.key,
													value: event.currentTarget.value
												} ) }
										/>
									</td>
									<td class="actionsCell">
										<ConfirmButton
											label="Delete"
											confirm="Delete it? This can't be undone."
											yes="Yes, delete"
											onConfirm={ () =>
												props.run( {
													kind: "removeItem",
													area: props.area,
													key: item.key
												} ) }
										/>
									</td>
								</tr>
							) }
						</For>
					</tbody>
				</table>
			</Show>
			<div class="addRow">
				<input
					class="input"
					placeholder="Key"
					aria-label={ `New ${props.area} key` }
					value={ newKey() }
					onInput={ ( event ) => setNewKey( event.currentTarget.value ) }
				/>
				<input
					class="input"
					placeholder="Value"
					aria-label={ `New ${props.area} value` }
					value={ newValue() }
					onInput={ ( event ) => setNewValue( event.currentTarget.value ) }
				/>
				<button
					class="miniButton"
					disabled={ !newKey() }
					onClick={ () => {
						props.run( {
							kind: "setItem",
							area: props.area,
							key: newKey(),
							value: newValue()
						} );
						setNewKey( "" );
						setNewValue( "" );
					} }
				>
					Add
				</button>
				<Show when={ props.items.length > 0 }>
					<ConfirmButton
						label="Clear"
						confirm={ `Remove all ${props.items.length}? This can't be undone.` }
						yes="Yes, clear"
						onConfirm={ () => props.run( { kind: "clearArea", area: props.area } ) }
					/>
				</Show>
			</div>
		</>
	);
};

const Databases = ( props: { data: SiteData; run: ( operation: SiteDataOperation ) => void } ) => (
	<For each={ props.data.databases }>
		{ ( database ) => (
			<div>
				<div class="groupHeader">
					<h4 class="subTitle">
						{ database.name }{" "}
						<span class="muted">
							v{ database.version }
						</span>
					</h4>
					<ConfirmButton
						label="Delete database"
						confirm="Delete the whole database? This can't be undone."
						yes="Yes, delete"
						onConfirm={ () =>
							props.run( { kind: "deleteDatabase", database: database.name } ) }
					/>
				</div>
				<For each={ database.stores }>
					{ ( store ) => (
						<div aria-label={ `${database.name} ${store.name}` }>
							<div class="groupHeader">
								<span class="small">
									{ store.name } - { store.count } records{ store
											.keyPath
										? ` - key ${store.keyPath}`
										: "" }
								</span>
								<ConfirmButton
									label="Clear"
									confirm="Remove every record? This can't be undone."
									yes="Yes, clear"
									onConfirm={ () =>
										props.run( {
											kind: "clearStore",
											database: database.name,
											store: store.name
										} ) }
								/>
							</div>
							<table class="dataTable">
								<tbody>
									<For each={ store.records }>
										{ ( record ) => (
											<tr>
												<td>
													{ record.keyText }
												</td>
												<td>
													<Show
														when={ record.isEditable }
														fallback={ record.value }
													>
														<input
															class="input"
															aria-label={ `${store.name} ${record.keyText}` }
															value={ record.value }
															onChange={ ( event ) =>
																props.run( {
																	kind: "putRecord",
																	database: database.name,
																	store: store.name,
																	keyJson: record.keyJson,
																	value: event.currentTarget.value
																} ) }
														/>
													</Show>
												</td>
												<td class="actionsCell">
													<ConfirmButton
														label="Delete"
														confirm="Delete it? This can't be undone."
														yes="Yes, delete"
														onConfirm={ () =>
															props.run( {
																kind: "deleteRecord",
																database: database.name,
																store: store.name,
																keyJson: record.keyJson
															} ) }
													/>
												</td>
											</tr>
										) }
									</For>
								</tbody>
							</table>
						</div>
					) }
				</For>
			</div>
		) }
	</For>
);

const Cookies = ( props: { tabId: number } ) => {
	const [ allowed, setAllowed ] = createSignal<boolean | null>( null );
	void chrome.permissions.contains( { permissions: [ "cookies" ] } ).then( setAllowed );
	const [ cookies, { refetch } ] = createResource(
		() => allowed() || null,
		async () =>
			( await sendRequest( {
				type: "cookies",
				tabId: props.tabId,
				operation: { kind: "list" }
			} ) ) as CookieInfo[] | null ?? []
	);
	const [ name, setName ] = createSignal( "" );
	const [ value, setValue ] = createSignal( "" );
	const run = async ( operation: Parameters<typeof sendRequest>[0] ) => {
		await sendRequest( operation );
		void refetch();
	};
	return (
		<Section title="Cookies" count={ cookies()?.length ?? 0 }>
			<Show
				when={ allowed() }
				fallback={ 
					<button
						class="miniButton"
						onClick={ async () =>
							setAllowed(
								await chrome.permissions.request( { permissions: [ "cookies" ] } )
							) }
					>
						Show cookies
					</button>
				 }
			>
				<table class="dataTable">
					<tbody>
						<For each={ cookies() ?? [] }>
							{ ( cookie ) => (
								<tr>
									<td>
										{ cookie.name }
										<span class="muted small">
											{ " " }
											{ [
												cookie.httpOnly && "HttpOnly",
												cookie.secure && "Secure",
												cookie.sameSite
											]
												.filter( Boolean )
												.join( " - " ) }
										</span>
									</td>
									<td>
										<input
											class="input"
											aria-label={ `cookie ${cookie.name}` }
											value={ cookie.value }
											onChange={ ( event ) =>
												void run( {
													type: "cookies",
													tabId: props.tabId,
													operation: {
														kind: "set",
														name: cookie.name,
														value: event.currentTarget.value,
														path: cookie.path
													}
												} ) }
										/>
									</td>
									<td class="actionsCell">
										<ConfirmButton
											label="Delete"
											confirm="Delete it? This can't be undone."
											yes="Yes, delete"
											onConfirm={ () =>
												void run( {
													type: "cookies",
													tabId: props.tabId,
													operation: { kind: "remove", name: cookie.name }
												} ) }
										/>
									</td>
								</tr>
							) }
						</For>
					</tbody>
				</table>
				<div class="addRow">
					<input
						class="input"
						placeholder="Name"
						aria-label="New cookie name"
						value={ name() }
						onInput={ ( event ) => setName( event.currentTarget.value ) }
					/>
					<input
						class="input"
						placeholder="Value"
						aria-label="New cookie value"
						value={ value() }
						onInput={ ( event ) => setValue( event.currentTarget.value ) }
					/>
					<button
						class="miniButton"
						disabled={ !name() }
						onClick={ () => {
							void run( {
								type: "cookies",
								tabId: props.tabId,
								operation: { kind: "set", name: name(), value: value(), path: "/" }
							} );
							setName( "" );
							setValue( "" );
						} }
					>
						Add
					</button>
				</div>
			</Show>
		</Section>
	);
};

const resetSummaryOf = ( data: SiteData ) =>
	[
		`${data.local.length} local`,
		`${data.session.length} session`,
		`${data.databases.length} databases`,
		`${data.caches.length} caches`,
		`${data.files.length} files`,
		`${data.workers.length} service workers`,
		`${data.buckets.length} buckets`,
		"cookies and HTTP cache"
	]
		.join( ", " );

export const SiteView = ( props: { tabId: number } ) => {
	const [ data, { refetch } ] = createResource( async () =>
		( await sendRequest( {
			type: "siteData",
			tabId: props.tabId,
			operation: { kind: "list" }
		} ) ) as SiteData | null
	);
	const run = async ( operation: SiteDataOperation ) => {
		await sendRequest( { type: "siteData", tabId: props.tabId, operation } );
		void refetch();
	};
	const readFile = async ( path: string ) => {
		const base64 = await sendRequest( {
			type: "siteData",
			tabId: props.tabId,
			operation: { kind: "readFile", path }
		} );
		return typeof base64 === "string" ? base64 : null;
	};
	const downloadFile = async ( path: string ) => {
		const base64 = await readFile( path );
		if ( base64 !== null ) download( path.split( "/" ).pop() ?? path, base64 );
	};
	const upload = async ( folder: string, files: FileList | null ) => {
		const file = files?.[0];
		if ( !file ) return;
		const path = folder ? `${folder}/${file.name}` : file.name;
		await run( { kind: "writeFile", path, base64: await fileAsBase64( file ) } );
	};
	const reset = async () => {
		await sendRequest( { type: "resetSite", tabId: props.tabId } );
		void refetch();
	};
	return (
		<Show
			when={ data() }
			fallback={ 
				<p class="muted">
					{ data.loading
						? "Reading site data"
						: "Site data isn't available on this page." }
				</p>
			 }
		>
			{ ( current ) => (
				<div class="stack" aria-label="Site data">
					<div class="settings">
						<div class="groupHeader">
							<h2 class="settingsTitle">
								{ current().origin }
							</h2>
							<button class="textButton" onClick={ () => void refetch() }>
								Refresh
							</button>
						</div>
						<p class="muted small">
							{ sizeText( current().usage.usage ) } of{" "}
							{ sizeText( current().usage.quota ) }
						</p>
						<ConfirmButton
							class="miniButton"
							label="Reset this site"
							confirm={ `Removes ${
								resetSummaryOf( current() )
							}, then reloads. This can't be undone.` }
							yes="Yes, reset"
							onConfirm={ () => void reset() }
						/>
						<WindowOutline strong />
					</div>
					<Section title="Local storage" count={ current().local.length }>
						<StorageTable area="local" items={ current().local } run={ run } />
					</Section>
					<Section title="Session storage" count={ current().session.length }>
						<StorageTable area="session" items={ current().session } run={ run } />
					</Section>
					<Section title="IndexedDB" count={ current().databases.length }>
						<Databases data={ current() } run={ run } />
					</Section>
					<Section title="Cache storage" count={ current().caches.length }>
						<For each={ current().caches }>
							{ ( cache ) => (
								<div>
									<div class="groupHeader">
										<h4 class="subTitle">
											{ cache.name }
										</h4>
										<ConfirmButton
											label="Delete cache"
											confirm="Delete the cache? This can't be undone."
											yes="Yes, delete"
											onConfirm={ () =>
												void run( {
													kind: "deleteCache",
													name: cache.name
												} ) }
										/>
									</div>
									<table class="dataTable">
										<tbody>
											<For each={ cache.entries }>
												{ ( url ) => (
													<tr>
														<td>
															{ url }
														</td>
														<td class="actionsCell">
															<ConfirmButton
																label="Delete"
																confirm="Delete it? This can't be undone."
																yes="Yes, delete"
																onConfirm={ () =>
																	void run( {
																		kind: "deleteCacheEntry",
																		name: cache.name,
																		url
																	} ) }
															/>
														</td>
													</tr>
												) }
											</For>
										</tbody>
									</table>
								</div>
							) }
						</For>
					</Section>
					<FileTree
						files={ current().files }
						run={ run }
						read={ readFile }
						download={ ( path ) => void downloadFile( path ) }
						upload={ upload }
					/>
					<Section title="Service workers" count={ current().workers.length }>
						<table class="dataTable">
							<tbody>
								<For each={ current().workers }>
									{ ( worker ) => (
										<tr>
											<td>
												{ worker.scope }
												<span class="muted small">
													{ " " }
													{ worker.state }
												</span>
											</td>
											<td class="actionsCell">
												<Show when={ worker.isWaiting }>
													<button
														class="miniButton"
														onClick={ () =>
															void run( {
																kind: "skipWaiting",
																scope: worker.scope
															} ) }
													>
														Skip waiting
													</button>
												</Show>
												<button
													class="miniButton"
													onClick={ () =>
														void run( {
															kind: "updateWorker",
															scope: worker.scope
														} ) }
												>
													Update
												</button>
												<ConfirmButton
													label="Unregister"
													confirm="Unregister it? This can't be undone."
													yes="Yes, unregister"
													onConfirm={ () =>
														void run( {
															kind: "unregisterWorker",
															scope: worker.scope
														} ) }
												/>
											</td>
										</tr>
									) }
								</For>
							</tbody>
						</table>
					</Section>
					<Section title="Storage buckets" count={ current().buckets.length }>
						<table class="dataTable">
							<tbody>
								<For each={ current().buckets }>
									{ ( bucket ) => (
										<tr>
											<td>
												{ bucket.name }
											</td>
											<td>
												{ bucket.persisted ? "persisted" : "best effort" } -
												{" "}
												{ bucket.durability } - { sizeText( bucket.usage ) }
											</td>
											<td class="actionsCell">
												<ConfirmButton
													label="Delete"
													confirm="Delete the bucket? This can't be undone."
													yes="Yes, delete"
													onConfirm={ () =>
														void run( {
															kind: "deleteBucket",
															name: bucket.name
														} ) }
												/>
											</td>
										</tr>
									) }
								</For>
							</tbody>
						</table>
					</Section>
					<Cookies tabId={ props.tabId } />
				</div>
			) }
		</Show>
	);
};
