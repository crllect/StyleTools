import { createSignal, onCleanup } from "solid-js";

const refreshDelayMs = 40;

export const createPolled = <Value>( load: () => Promise<Value | null>, intervalMs: number ) => {
	const [ value, setValue ] = createSignal<Value | null>( null );
	let timer: ReturnType<typeof setTimeout> | undefined;
	let isPolling = true;
	let isLoading = false;
	let wantsRefresh = false;

	const schedule = ( delayMs: number ) => {
		clearTimeout( timer );
		timer = setTimeout( () => void poll(), delayMs );
	};

	const poll = async () => {
		isLoading = true;
		wantsRefresh = false;
		try {
			const next = await load();
			if ( isPolling ) setValue( () => next );
		} catch {
			return;
		} finally {
			isLoading = false;
			if ( isPolling ) schedule( wantsRefresh ? refreshDelayMs : intervalMs );
		}
	};

	const refreshSoon = () => {
		if ( isLoading ) wantsRefresh = true;
		else schedule( refreshDelayMs );
	};

	void poll();
	onCleanup( () => {
		isPolling = false;
		clearTimeout( timer );
	} );
	return { value, refreshSoon };
};
