import { openShadowRootsEventName, rootModeQueryEventName } from "../shared/frames/shadowProtocol";

type Getter<Target, Value> = ( this: Target ) => Value;

const installedKey = Symbol.for( "styleTools.openShadowRoots" );

const getterOf = <Target, Value>( prototype: object, property: string ) => {
	const descriptor = Object.getOwnPropertyDescriptor( prototype, property );
	if ( !descriptor?.get ) throw new Error( `No getter for ${property}` );
	return { descriptor, get: descriptor.get as Getter<Target, Value> };
};

const replaceGetter = <Target, Value>(
	prototype: object,
	property: string,
	read: ( target: Target, realValue: Value ) => Value
) => {
	const { descriptor, get } = getterOf<Target, Value>( prototype, property );
	Object.defineProperty( prototype, property, {
		...descriptor,
		get: new Proxy( get, {
			apply: ( realGet, target: Target, args: [] ) =>
				read( target, Reflect.apply( realGet, target, args ) )
		} )
	} );
	return get;
};

const installOpening = () => {
	const fakedClosed = new WeakSet<ShadowRoot>();
	let isOpening = true;

	Element.prototype.attachShadow = new Proxy( Element.prototype.attachShadow, {
		apply: ( realAttach, element: Element, [ init ]: [ ShadowRootInit ] ) => {
			if ( !isOpening || init.mode !== "closed" ) {
				return Reflect.apply( realAttach, element, [ init ] );
			}
			const root: ShadowRoot = Reflect.apply( realAttach, element, [ {
				...init,
				mode: "open"
			} ] );
			fakedClosed.add( root );
			return root;
		}
	} );

	const realShadowRootGetter = replaceGetter<Element, ShadowRoot | null>(
		Element.prototype,
		"shadowRoot",
		( _element, root ) => ( root && fakedClosed.has( root ) ? null : root )
	);

	const isHiddenFrom = ( node: unknown, viewer: unknown ) => {
		if ( !( node instanceof Node ) ) return false;
		for (
			let root = node.getRootNode();
			root instanceof ShadowRoot;
			root = root.host.getRootNode()
		) {
			if ( fakedClosed.has( root ) && !isInside( viewer, root ) ) return true;
		}
		return false;
	};

	const isInside = ( viewer: unknown, root: ShadowRoot ) => {
		if ( !( viewer instanceof Node ) ) return false;
		for (
			let current = viewer.getRootNode();
			current instanceof ShadowRoot;
			current = current.host.getRootNode()
		) {
			if ( current === root ) return true;
		}
		return false;
	};

	Event.prototype.composedPath = new Proxy( Event.prototype.composedPath, {
		apply: ( realComposedPath, event: Event, args: [] ) => {
			const path: EventTarget[] = Reflect.apply( realComposedPath, event, args );
			return path.filter( ( target ) => !isHiddenFrom( target, event.currentTarget ) );
		}
	} );

	replaceGetter<Element | Text, HTMLSlotElement | null>(
		Element.prototype,
		"assignedSlot",
		( _node, slot ) => ( slot && isHiddenFrom( slot, null ) ? null : slot )
	);
	replaceGetter<Element | Text, HTMLSlotElement | null>(
		Text.prototype,
		"assignedSlot",
		( _node, slot ) => ( slot && isHiddenFrom( slot, null ) ? null : slot )
	);

	replaceGetter<ShadowRoot, ShadowRootMode>(
		ShadowRoot.prototype,
		"mode",
		( root, mode ) => ( fakedClosed.has( root ) ? "closed" : mode )
	);

	document.addEventListener( rootModeQueryEventName, ( event ) => {
		if ( !( event.target instanceof Element ) ) return;
		const realRoot = Reflect.apply( realShadowRootGetter, event.target, [] );
		if ( realRoot && fakedClosed.has( realRoot ) ) event.preventDefault();
	}, { capture: true } );

	document.addEventListener( openShadowRootsEventName, ( event ) => {
		isOpening = event instanceof CustomEvent && event.detail === "on";
	} );
};

if ( !Reflect.get( window, installedKey ) ) {
	Reflect.set( window, installedKey, true );
	installOpening();
}
