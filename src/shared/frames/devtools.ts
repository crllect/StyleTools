export const devtoolsApiKey = "styleToolsDevtools";

export const elementsPicks = [ "selected", "ignored", "ours", "unchanged" ] as const;

export type ElementsPick = typeof elementsPicks[number];

export const pickChannelName = "style-tools-elements-pick";

export type PickReport = { tabId: number; pick: ElementsPick };

export const isPickReport = ( value: unknown ): value is PickReport =>
	typeof value === "object"
	&& value !== null
	&& "tabId" in value
	&& typeof value.tabId === "number"
	&& "pick" in value
	&& elementsPicks.some( ( pick ) => pick === value.pick );

export const handlersMarker = "data-st-handlers";

export const recentPicksExpression = "[ $0, $1, $2, $3, $4 ]";

export type DevtoolsApi = {
	select: ( recent: unknown[], force: boolean ) => ElementsPick;
	selected: () => Element | null;
	elementOf: ( id: number ) => Element | null;
	frameWithToken: ( token: string ) => Element | null;
	nodeInFrame: ( token: string, id: number ) => Element | null;
	markCaptured: () => string | null;
	unmarkCaptured: () => void;
};

export const isElementNode = ( value: unknown ): value is Element =>
	typeof value === "object"
	&& value !== null
	&& "nodeType" in value
	&& value.nodeType === 1;

export const createRecentPicks = () => {
	let seen: (WeakRef<object> | null)[] | null = null;

	const matches = ( known: (WeakRef<object> | null)[], recent: unknown[] ) =>
		recent.length === known.length
		&& recent.every( ( item, index ) =>
			( known[index]?.deref() ?? null ) === ( item ?? null )
		);

	return ( recent: unknown[] ) => {
		const isUnchanged = seen !== null && matches( seen, recent );
		seen = recent.map( ( item ) =>
			typeof item === "object" && item !== null ? new WeakRef( item ) : null
		);
		return isUnchanged;
	};
};

declare global {
	interface Window {
		styleToolsDevtools?: DevtoolsApi;
	}
}
