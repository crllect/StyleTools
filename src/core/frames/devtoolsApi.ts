import type { DevtoolsApi, ElementsPick } from "../../shared/frames/devtools";
import { createRecentPicks, devtoolsApiKey, isElementNode } from "../../shared/frames/devtools";
import { maxFrameDepth } from "../../shared/frames/frames";
import { sendRequest } from "../../shared/protocol";
import { frameTokenOf, isFrameElement } from "./frames";
import { allElements } from "./shadowRoots";

type FrameNodes = {
	idOf: ( element: Element ) => number;
	elementOf: ( id: number ) => Element | null;
};

const maxVisitedWindows = 200;

const attempt = <Value>( read: () => Value ) => {
	try {
		return read();
	} catch {
		return null;
	}
};

const childWindowsOf = ( view: Window ) =>
	Array
		.from( { length: attempt( () => view.frames.length ) ?? 0 }, ( _, index ) =>
			attempt( () => view.frames[index] ?? null ) )
		.filter( ( child ): child is Window =>
			child !== null
		);

const descendantWindows = () => {
	const found: Window[] = [];
	const visit = ( view: Window, depth: number ) => {
		if ( depth >= maxFrameDepth ) return;
		for ( const child of childWindowsOf( view ) ) {
			if ( found.length >= maxVisitedWindows ) return;
			found.push( child );
			visit( child, depth + 1 );
		}
	};
	visit( window, 0 );
	return found;
};

const reachableApis = () =>
	[ window, ...descendantWindows() ].flatMap( ( view ) => {
		const api = attempt( () => ( view.document ? view.styleToolsDevtools : null ) );
		return api ? [ { view, api } ] : [];
	} );

const firstFound = <Value>( reads: (() => Value | null | undefined)[] ) => {
	for ( const read of reads ) {
		const found = attempt( read );
		if ( found ) return found;
	}
	return null;
};

const nodeInChildFrames = ( token: string, id: number ): Element | null => {
	const reachable = reachableApis();
	return firstFound( [
		...reachable.map( ( { view, api } ) => () =>
			view.styleToolsBootstrap?.token === token ? api.elementOf( id ) : null
		),
		...reachable.map( ( { api } ) => () => api.frameWithToken( token ) )
	] );
};

const frameWithToken = ( token: string ) =>
	allElements().filter( isFrameElement ).find( ( frame ) => frameTokenOf( frame ) === token )
		?? null;

const pickInOtherDocument = ( element: Element, recent: unknown[] ): ElementsPick =>
	firstFound(
		reachableApis().map( ( { view, api } ) => () =>
			view !== window && view.document === element.ownerDocument
				? api.select( recent, true )
				: null
		)
	) ?? "ignored";

export const createElementsPicker = ( pickHere: ( element: Element ) => ElementsPick ) => {
	const isUnchanged = createRecentPicks();
	return ( recent: unknown[], force: boolean ): ElementsPick => {
		if ( isUnchanged( recent ) && !force ) return "unchanged";
		const [ element ] = recent;
		if ( !isElementNode( element ) ) return "ignored";
		return element.ownerDocument === document
			? pickHere( element )
			: pickInOtherDocument( element, recent );
	};
};

export const devtoolsFrameParts = { frameWithToken, nodeInFrame: nodeInChildFrames };

export const installFrameDevtoolsApi = ( nodes: FrameNodes ) => {
	const api: DevtoolsApi = {
		select: createElementsPicker( ( element ) => {
			void sendRequest( { type: "frameElementPicked", id: nodes.idOf( element ) } );
			return "selected";
		} ),
		...devtoolsFrameParts,
		selected: () => null,
		elementOf: nodes.elementOf,
		markCaptured: () => null,
		unmarkCaptured: () => {}
	};
	window.styleToolsDevtools = api;
	return () => Reflect.deleteProperty( window, devtoolsApiKey );
};
