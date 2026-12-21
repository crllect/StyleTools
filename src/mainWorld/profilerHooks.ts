type WasmRecord = {
	bytes: number;
	compileMs: number;
	instantiateMs: number;
	imports: number;
	exports: number;
	memoryPages: number[];
	at: number;
};

const recordsKey = Symbol.for( "styleTools.wasmRecords" );
const installedKey = Symbol.for( "styleTools.profilerHooks" );
const maxRecords = 200;

const installProfilerHooks = () => {
	const records: WasmRecord[] = [];
	const modules = new WeakMap<WebAssembly.Module, WasmRecord>();
	Object.defineProperty( window, recordsKey, { value: records } );

	const sizeOf = ( source: unknown ) => {
		if ( source instanceof ArrayBuffer ) return source.byteLength;
		if ( ArrayBuffer.isView( source ) ) return source.byteLength;
		return 0;
	};

	const remember = ( module: WebAssembly.Module, bytes: number, compileMs: number ) => {
		const record: WasmRecord = {
			bytes,
			compileMs,
			instantiateMs: 0,
			imports: WebAssembly.Module.imports( module ).length,
			exports: WebAssembly.Module.exports( module ).length,
			memoryPages: [],
			at: performance.now()
		};
		if ( records.length < maxRecords ) records.push( record );
		modules.set( module, record );
		return record;
	};

	const watchMemory = ( instance: WebAssembly.Instance, record: WasmRecord ) => {
		for ( const value of Object.values( instance.exports ) ) {
			if ( value instanceof WebAssembly.Memory ) {
				record.memoryPages.push( value.buffer.byteLength / 65536 );
			}
		}
	};

	const realCompile = WebAssembly.compile;
	WebAssembly.compile = async ( source ) => {
		const started = performance.now();
		const module = await realCompile( source );
		remember( module, sizeOf( source ), performance.now() - started );
		return module;
	};

	const realCompileStreaming = WebAssembly.compileStreaming;
	WebAssembly.compileStreaming = async ( source ) => {
		const response = await source;
		const bytes = Number( response.headers.get( "content-length" ) ?? 0 );
		const started = performance.now();
		const module = await realCompileStreaming( response );
		remember( module, bytes, performance.now() - started );
		return module;
	};

	const realInstantiate = WebAssembly.instantiate as (
		source: BufferSource | WebAssembly.Module,
		imports?: WebAssembly.Imports
	) => Promise<WebAssembly.WebAssemblyInstantiatedSource | WebAssembly.Instance>;
	WebAssembly.instantiate =
		( async ( source: BufferSource | WebAssembly.Module, imports?: WebAssembly.Imports ) => {
			const started = performance.now();
			const result = await realInstantiate( source, imports );
			const elapsed = performance.now() - started;
			if ( result instanceof WebAssembly.Instance ) {
				const record = source instanceof WebAssembly.Module
					? modules.get( source )
					: undefined;
				if ( record ) {
					record.instantiateMs += elapsed;
					watchMemory( result, record );
				}
				return result;
			}
			const record = remember( result.module, sizeOf( source ), elapsed );
			record.instantiateMs = elapsed;
			watchMemory( result.instance, record );
			return result;
		} ) as typeof WebAssembly.instantiate;

	const realInstantiateStreaming = WebAssembly.instantiateStreaming;
	WebAssembly.instantiateStreaming = async ( source, imports ) => {
		const response = await source;
		const bytes = Number( response.headers.get( "content-length" ) ?? 0 );
		const started = performance.now();
		const result = await realInstantiateStreaming( response, imports );
		const record = remember( result.module, bytes, performance.now() - started );
		watchMemory( result.instance, record );
		return result;
	};

	const realGrow = WebAssembly.Memory.prototype.grow;
	WebAssembly.Memory.prototype.grow = function ( this: WebAssembly.Memory, delta: number ) {
		const previous = Reflect.apply( realGrow, this, [ delta ] ) as number;
		const latest = records.at( -1 );
		if ( latest ) latest.memoryPages.push( previous + delta );
		return previous;
	};
};

if ( !Reflect.get( window, installedKey ) ) {
	Reflect.set( window, installedKey, true );
	if ( typeof WebAssembly === "object" ) installProfilerHooks();
}
