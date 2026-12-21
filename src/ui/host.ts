import { customHtmlElement } from "../core/html";
const hostTagName = "style-tools";

const pageProofHostCss = `
	all: initial !important;
	position: fixed !important;
	top: 0 !important;
	left: 0 !important;
	width: 0 !important;
	height: 0 !important;
	z-index: 2147483647 !important;
	pointer-events: none !important;
`;

const pageHiddenEvents = [
	"pointerdown",
	"pointerup",
	"pointermove",
	"pointerover",
	"pointerout",
	"pointercancel",
	"mousedown",
	"mouseup",
	"mousemove",
	"mouseover",
	"mouseout",
	"click",
	"dblclick",
	"auxclick",
	"contextmenu",
	"wheel",
	"touchstart",
	"touchmove",
	"touchend",
	"touchcancel"
];

export const removeOrphanedHosts = () => {
	document.querySelectorAll( hostTagName ).forEach( ( orphanedHost ) => orphanedHost.remove() );
};

export const createHost = () => {
	const host = customHtmlElement( hostTagName );
	host.style.cssText = pageProofHostCss;
	host.setAttribute( "popover", "manual" );
	const shadowRoot = host.attachShadow( { mode: "closed" } );
	return { host, shadowRoot };
};

const raiseToTopLayer = ( host: HTMLElement ) => {
	if ( !host.isConnected || typeof host.showPopover !== "function" ) return;
	try {
		if ( host.matches( ":popover-open" ) ) host.hidePopover();
		host.showPopover();
	} catch {
		return;
	}
};

const isModalDialog = ( target: unknown ): target is HTMLDialogElement =>
	target instanceof HTMLDialogElement && target.isConnected && target.matches( ":modal" );

export const createHostPlacement = (
	host: HTMLElement,
	shadowRoot: ShadowRoot,
	wantsPointer: () => boolean
) => {
	let openModals: HTMLDialogElement[] = [];
	let isAttached = false;
	let awayCount = 0;
	let isQueued = false;
	let watchFrame: number | null = null;
	let listeners: AbortController | null = null;
	let dialogWatcher: MutationObserver | null = null;

	const remember = ( dialog: HTMLDialogElement ) => {
		openModals = [ ...openModals.filter( ( open ) => open !== dialog ), dialog ];
	};

	const homeOf = (): Element => {
		openModals = openModals.filter( isModalDialog );
		const topModal = awayCount === 0 ? openModals.at( -1 ) : undefined;
		return topModal ?? document.documentElement;
	};

	const isInDialog = () => host.parentNode instanceof HTMLDialogElement;

	const stopWatching = () => {
		if ( watchFrame !== null ) cancelAnimationFrame( watchFrame );
		watchFrame = null;
	};

	const settle = () => {
		if ( !isAttached ) return;
		const home = homeOf();
		if ( host.parentNode !== home ) home.append( host );
		raiseToTopLayer( host );
		watchWhileInDialog();
	};

	const checkHome = () => {
		watchFrame = null;
		if ( !isAttached ) return;
		if ( host.parentNode !== homeOf() ) settle();
		else watchWhileInDialog();
	};

	const watchWhileInDialog = () => {
		if ( watchFrame !== null || !isInDialog() ) return;
		watchFrame = requestAnimationFrame( checkHome );
	};

	const settleSoon = () => {
		if ( isQueued ) return;
		isQueued = true;
		queueMicrotask( () => {
			isQueued = false;
			settle();
		} );
	};

	const noteDialog = ( target: EventTarget | Node | null ) => {
		if ( target === host ) return;
		if ( isModalDialog( target ) ) remember( target );
		settleSoon();
	};

	const followModalUnderPointer = ( event: PointerEvent ) => {
		if ( !wantsPointer() ) return;
		const path = event.composedPath();
		if ( path.includes( host ) ) return;
		const dialog = path.find( isModalDialog );
		if ( !dialog ) return;
		remember( dialog );
		settle();
	};

	const keepEventsFromPage = ( event: Event ) => {
		if ( isInDialog() ) event.stopPropagation();
	};

	const listen = () => {
		listeners = new AbortController();
		const { signal } = listeners;
		document.addEventListener( "toggle", ( event ) => noteDialog( event.target ), {
			capture: true,
			signal
		} );
		window.addEventListener( "pointermove", followModalUnderPointer, {
			capture: true,
			passive: true,
			signal
		} );
		pageHiddenEvents.forEach( ( type ) =>
			shadowRoot.addEventListener( type, keepEventsFromPage, { signal } )
		);
		dialogWatcher = new MutationObserver( ( records ) => {
			records
				.filter( ( record ) => record.target instanceof HTMLDialogElement )
				.forEach( ( record ) => noteDialog( record.target ) );
		} );
		dialogWatcher.observe( document.documentElement, {
			subtree: true,
			attributes: true,
			attributeFilter: [ "open" ]
		} );
	};

	const stopListening = () => {
		listeners?.abort();
		listeners = null;
		dialogWatcher?.disconnect();
		dialogWatcher = null;
	};

	const attach = () => {
		if ( !isAttached ) {
			isAttached = true;
			listen();
			document.querySelectorAll( "dialog" ).forEach( ( dialog ) => {
				if ( isModalDialog( dialog ) ) remember( dialog );
			} );
		}
		settle();
	};

	const detach = () => {
		isAttached = false;
		stopListening();
		stopWatching();
		openModals = [];
		host.remove();
	};

	const withHostAway = async <Result>( work: () => Promise<Result> ) => {
		awayCount += 1;
		settle();
		try {
			return await work();
		} finally {
			awayCount -= 1;
			settle();
		}
	};

	return { attach, detach, withHostAway };
};
