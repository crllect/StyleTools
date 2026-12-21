import type { StackEntry } from "../../shared/frames/frameQueries";
import { maxStackEntries } from "../../shared/frames/frameQueries";
import type { NodeRef } from "../../shared/properties";
import { createElement } from "../../ui/dom";
import type { FrameElement } from "../frames/frames";
import { isFrameElement } from "../frames/frames";
import { parentAcrossShadows, shadowRootOf } from "../frames/shadowRoots";
import type { Point } from "../overlay/geometry";
import { shortNameOf } from "../selectors/selector";

const dwellMs = 600;
const leaveDistance = 14;
const maxEntries = maxStackEntries;
const offset = 14;

const depthOf = ( element: Element ) => {
	let depth = 0;
	for (
		let current = parentAcrossShadows( element );
		current;
		current = parentAcrossShadows( current )
	) {
		depth++;
	}
	return depth;
};

export const stackAt = ( isExcluded: ( element: Element ) => boolean, { x, y }: Point ) => {
	const found: Element[] = [];
	const visit = ( root: Document | ShadowRoot ) => {
		for ( const element of root.elementsFromPoint( x, y ) ) {
			if ( isExcluded( element ) || found.includes( element ) ) continue;
			if ( root !== document && !root.contains( element ) ) continue;
			found.push( element );
			const shadow = shadowRootOf( element );
			if ( shadow ) visit( shadow );
		}
	};
	visit( document );
	return found
		.filter( ( element ) => element !== document.documentElement )
		.map( ( element ) => ( { element, depth: depthOf( element ) } ) )
		.sort( ( first, second ) => first.depth - second.depth )
		.slice( -maxEntries );
};

export type StackChoice = { element: Element; node: null } | { element: null; node: NodeRef };

export type RemoteStack = { token: string; entries: StackEntry[] };

type StackPickerOptions = {
	host: HTMLElement;
	onPreview: ( choice: StackChoice | null ) => void;
	onPick: ( choice: StackChoice ) => void;
	remoteStack: ( frame: FrameElement, point: Point ) => Promise<RemoteStack | null>;
};

type Listed = { choice: StackChoice; label: string; depth: number };

const frameAt = ( host: HTMLElement, { x, y }: Point ) =>
	document.elementsFromPoint( x, y ).find( ( element ): element is FrameElement =>
		element !== host && isFrameElement( element )
	) ?? null;

const localListed = ( host: HTMLElement, point: Point ): Listed[] =>
	stackAt( ( element ) => element === host, point ).map( ( { element, depth } ) => ( {
		choice: { element, node: null },
		label: shortNameOf( element ),
		depth
	} ) );

const remoteListed = ( frame: FrameElement, { token, entries }: RemoteStack ): Listed[] => {
	const frameDepth = depthOf( frame ) + 1;
	return entries.map( ( { id, label, depth } ) => ( {
		choice: { element: null, node: { frame: token, id } },
		label,
		depth: frameDepth + depth
	} ) );
};

const deepestListed = ( listed: Listed[] ) =>
	[ ...listed ].sort( ( first, second ) => first.depth - second.depth ).slice( -maxEntries );

export const createStackPicker = (
	{ host, onPreview, onPick, remoteStack }: StackPickerOptions
) => {
	const element = createElement( "div", {
		class: "stackPicker",
		role: "listbox",
		"aria-label": "Elements here"
	} );
	element.hidden = true;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let openedAt: Point | null = null;
	let openRequest = 0;

	const cancelPending = () => {
		clearTimeout( timer );
		openRequest++;
	};

	const hide = () => {
		cancelPending();
		if ( element.hidden ) return false;
		element.hidden = true;
		openedAt = null;
		onPreview( null );
		return true;
	};

	const render = ( listed: Listed[], point: Point ) => {
		const shallowest = listed[0]?.depth ?? 0;
		element.replaceChildren(
			...listed.map( ( { choice, label, depth } ) => {
				const item = createElement(
					"button",
					{ class: "stackItem", role: "option" },
					label
				);
				item.style.paddingLeft = `${8 + ( depth - shallowest ) * 8}px`;
				item.addEventListener( "pointerenter", () => onPreview( choice ) );
				item.addEventListener( "click", () => {
					hide();
					onPick( choice );
				} );
				return item;
			} )
		);
		element.hidden = false;
		openedAt = point;
		const { innerWidth, innerHeight } = window;
		const left = Math.min( point.x + offset, innerWidth - element.offsetWidth - 8 );
		const top = Math.min( point.y + offset, innerHeight - element.offsetHeight - 8 );
		element.style.left = `${Math.max( left, 8 )}px`;
		element.style.top = `${Math.max( top, 8 )}px`;
	};

	const addRemote = async ( local: Listed[], point: Point, request: number ) => {
		const frame = frameAt( host, point );
		const remote = frame ? await remoteStack( frame, point ) : null;
		if ( !frame || !remote || remote.entries.length === 0 || request !== openRequest ) return;
		const listed = deepestListed( [ ...local, ...remoteListed( frame, remote ) ] );
		if ( listed.length >= 2 ) render( listed, point );
	};

	const open = ( point: Point ) => {
		const local = deepestListed( localListed( host, point ) );
		if ( local.length >= 2 ) render( local, point );
		void addRemote( local, point, ++openRequest );
	};

	const track = ( point: Point ) => {
		if ( openedAt ) {
			if ( Math.hypot( point.x - openedAt.x, point.y - openedAt.y ) > leaveDistance ) hide();
			return;
		}
		cancelPending();
		timer = setTimeout( () => open( point ), dwellMs );
	};

	return {
		element,
		track,
		hide,
		cancelDwell: cancelPending,
		isOpen: () => !element.hidden
	};
};
