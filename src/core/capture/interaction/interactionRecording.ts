import type { RawStyle } from "../states/stateDeltas";
import { pseudoElements, rawStyleOf } from "../states/stateDeltas";

export const interactionTriggerTypes = [
	"click",
	"input",
	"change",
	"keydown",
	"pointerenter",
	"pointerleave"
] as const;

export type InteractionTriggerType = typeof interactionTriggerTypes[number];

export type InteractionTrigger = {
	type: InteractionTriggerType;
	target: Element;
	key: string | null;
	depth: number;
};

export type ElementState = {
	style: RawStyle;
	pseudo: RawStyle[];
	isRendered: boolean;
	attributes: ReadonlyMap<string, string>;
	text: string | null;
	checked: boolean | null;
	value: string | null;
};

export type RootFlags = { hover: boolean; focus: boolean; pressed: boolean };

export type InteractionSnapshot = {
	elements: ReadonlyMap<Element, ElementState>;
	flags: RootFlags;
};

export type InteractionStep = { trigger: InteractionTrigger; snapshot: InteractionSnapshot };

export type InteractionRecording = {
	root: Element;
	initial: InteractionSnapshot;
	steps: InteractionStep[];
};

export type InteractionOptions = {
	onNewElements: ( elements: Element[] ) => void;
	onStep: ( count: number ) => void;
};

const quietMs = 400;
const maxElements = 400;
const maxSteps = 40;
const unrecordedElements = "script, style, link, meta, noscript, template, title";
const trackedAttributes = new Set( [
	"href",
	"src",
	"alt",
	"title",
	"role",
	"tabindex",
	"open",
	"disabled",
	"checked",
	"selected",
	"placeholder",
	"value"
] );
const valueInputTypes = [ "range", "number", "color", "date", "time", "month", "week" ];
const triggerTargets =
	"button, a[href], input, select, textarea, label, summary, [role], [tabindex], [aria-controls], [aria-expanded]";

const isTrackedAttribute = ( name: string ) =>
	name.startsWith( "aria-" ) || trackedAttributes.has( name );

const attributesOf = ( element: Element ) =>
	new Map(
		[ ...element.attributes ]
			.filter( ( { name } ) => isTrackedAttribute( name ) )
			.map( ( { name, value } ) => [ name, value ] )
	);

const leafTextOf = ( element: Element ) =>
	element.children.length === 0 && !( element instanceof SVGElement )
		? element.textContent ?? ""
		: null;

const checkedOf = ( element: Element ) =>
	element instanceof HTMLInputElement && [ "checkbox", "radio" ].includes( element.type )
		? element.checked
		: null;

const valueOf = ( element: Element ) => {
	if ( element instanceof HTMLSelectElement ) return element.value;
	return element instanceof HTMLInputElement && valueInputTypes.includes( element.type )
		? element.value
		: null;
};

export const elementsOf = ( root: Element ) =>
	[ root, ...root.querySelectorAll( "*" ) ]
		.filter( ( element ) => !element.matches( unrecordedElements ) )
		.slice( 0, maxElements );

const matches = ( element: Element, selector: string ) => {
	try {
		return element.matches( selector );
	} catch {
		return false;
	}
};

const pseudoStylesOf = ( element: Element ) =>
	pseudoElements.map( ( pseudoElement ) => {
		const style = getComputedStyle( element, pseudoElement );
		return [ "none", "normal" ].includes( style.content )
			? new Map<string, string>()
			: rawStyleOf( element, pseudoElement );
	} );

export const snapshotOf = ( root: Element ): InteractionSnapshot => ( {
	elements: new Map(
		elementsOf( root ).map( ( element ) => [ element, {
			style: rawStyleOf( element ),
			pseudo: pseudoStylesOf( element ),
			isRendered: element.getClientRects().length > 0,
			attributes: attributesOf( element ),
			text: leafTextOf( element ),
			checked: checkedOf( element ),
			value: valueOf( element )
		} ] )
	),
	flags: {
		hover: matches( root, ":hover" ),
		focus: matches( root, ":focus-visible" ) || matches( root, ":has(:focus-visible)" ),
		pressed: matches( root, ":active" )
	}
} );

const formStateOf = ( snapshot: InteractionSnapshot ) =>
	JSON.stringify(
		[ ...snapshot.elements.values() ].map( ( { checked, value } ) => [ checked, value ] )
	);

export const isHoverTrigger = ( type: InteractionTriggerType ) =>
	type === "pointerenter" || type === "pointerleave";

const depthWithin = ( root: Element, element: Element ) => {
	let depth = 0;
	for (
		let current: Element | null = element;
		current && current !== root;
		current = current.parentElement
	) {
		depth++;
	}
	return depth;
};

const triggerTargetOf = ( root: Element, target: Element, type: InteractionTriggerType ) => {
	if ( isHoverTrigger( type ) ) return target;
	const interactive = target.closest( triggerTargets );
	return interactive && root.contains( interactive ) ? interactive : target;
};

export const startInteractionRecording = (
	root: Element,
	{ onNewElements, onStep }: InteractionOptions
) => {
	const initial = snapshotOf( root );
	const known = new Set( initial.elements.keys() );
	const steps: InteractionStep[] = [];
	const listeners = new AbortController();
	let pending: InteractionTrigger | null = null;
	let hasMutated = false;
	let quietTimer: ReturnType<typeof setTimeout> | undefined;
	let lastSnapshot = initial;

	const noteNewElements = ( snapshot: InteractionSnapshot ) => {
		const fresh = [ ...snapshot.elements.keys() ].filter( ( element ) =>
			!known.has( element )
		);
		fresh.forEach( ( element ) => known.add( element ) );
		if ( fresh.length > 0 ) onNewElements( fresh );
	};

	const closeStep = () => {
		clearTimeout( quietTimer );
		const trigger = pending;
		pending = null;
		if ( !trigger || !root.isConnected || steps.length >= maxSteps ) return;
		const snapshot = snapshotOf( root );
		const changedForm = formStateOf( snapshot ) !== formStateOf( lastSnapshot );
		if ( !hasMutated && !changedForm ) return;
		hasMutated = false;
		noteNewElements( snapshot );
		steps.push( { trigger, snapshot } );
		lastSnapshot = snapshot;
		onStep( steps.length );
	};

	const waitForQuiet = () => {
		clearTimeout( quietTimer );
		quietTimer = setTimeout( closeStep, quietMs );
	};

	const observer = new MutationObserver( () => {
		if ( !pending ) return;
		hasMutated = true;
		waitForQuiet();
	} );
	observer.observe( root, {
		subtree: true,
		childList: true,
		attributes: true,
		characterData: true
	} );

	const noteTrigger = ( type: InteractionTriggerType ) => ( event: Event ) => {
		if ( !event.isTrusted || !( event.target instanceof Element ) ) return;
		if ( !root.contains( event.target ) ) return;
		if ( pending && ( hasMutated || !isHoverTrigger( pending.type ) ) ) closeStep();
		hasMutated = false;
		const target = triggerTargetOf( root, event.target, type );
		pending = {
			type,
			target,
			key: event instanceof KeyboardEvent ? event.key : null,
			depth: depthWithin( root, target )
		};
		waitForQuiet();
	};
	for ( const type of interactionTriggerTypes ) {
		root.addEventListener( type, noteTrigger( type ), {
			capture: true,
			signal: listeners.signal
		} );
	}

	const stop = (): InteractionRecording => {
		if ( pending ) closeStep();
		clearTimeout( quietTimer );
		pending = null;
		observer.disconnect();
		listeners.abort();
		return { root, initial, steps };
	};

	return { stop, isAlive: () => root.isConnected };
};
