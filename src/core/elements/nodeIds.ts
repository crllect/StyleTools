export type NodeIds = ReturnType<typeof createNodeIds>;

const idSpacePerDocument = 2 ** 20;

const randomFirstId = () =>
	( crypto.getRandomValues( new Uint32Array( 1 ) )[0] ?? 0 ) * idSpacePerDocument;

export const createNodeIds = () => {
	const idsByElement = new WeakMap<Element, number>();
	const elementsById = new Map<number, WeakRef<Element>>();
	const forget = new FinalizationRegistry<number>( ( id ) => elementsById.delete( id ) );
	let nextId = randomFirstId();

	const idOf = ( element: Element ) => {
		const known = idsByElement.get( element );
		if ( known !== undefined ) return known;
		const id = nextId++;
		idsByElement.set( element, id );
		elementsById.set( id, new WeakRef( element ) );
		forget.register( element, id );
		return id;
	};

	const elementOf = ( id: number ) => {
		const element = elementsById.get( id )?.deref() ?? null;
		return element?.isConnected ? element : null;
	};

	return { idOf, elementOf };
};
