export const instantiateWasm = async <Exports>( file: string ) => {
	const response = await fetch( new URL( `../${file}`, location.href ) );
	const { instance } = await WebAssembly.instantiate( await response.arrayBuffer() );
	return instance.exports as unknown as Exports;
};

export const lazily = <Value>( create: () => Promise<Value> ) => {
	let loading: Promise<Value> | null = null;
	return () =>
		loading ??= create().catch( ( error: unknown ) => {
			loading = null;
			throw error;
		} );
};
