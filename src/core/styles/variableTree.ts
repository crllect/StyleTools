const referencePattern = /^\s*var\(\s*(--[\w-]+)/;

export const parentNameOf = ( value: string ) => referencePattern.exec( value )?.[1] ?? null;

type Named = { name: string };

export const nestedByReference = <Item extends Named>(
	items: Item[],
	valueOf: ( item: Item ) => string,
	tieBreak: ( first: Item, second: Item ) => number = () => 0
) => {
	const byName = ( first: Item, second: Item ) =>
		first.name.localeCompare( second.name ) || tieBreak( first, second );
	const owners = new Map<string, Item>();
	for ( const item of [ ...items ].sort( byName ) ) {
		if ( !owners.has( item.name ) ) owners.set( item.name, item );
	}
	const childrenOf = new Map<Item, Item[]>();
	const roots: Item[] = [];
	for ( const item of items ) {
		const parentName = parentNameOf( valueOf( item ) );
		const parent = parentName && parentName !== item.name
			? owners.get( parentName )
			: undefined;
		if ( parent ) childrenOf.set( parent, [ ...childrenOf.get( parent ) ?? [], item ] );
		else roots.push( item );
	}
	const ordered: { item: Item; depth: number }[] = [];
	const visited = new Set<Item>();
	const visit = ( item: Item, depth: number ) => {
		if ( visited.has( item ) ) return;
		visited.add( item );
		ordered.push( { item, depth } );
		[ ...childrenOf.get( item ) ?? [] ].sort( byName ).forEach( ( child ) =>
			visit( child, depth + 1 )
		);
	};
	roots.sort( byName ).forEach( ( root ) => visit( root, 0 ) );
	items.filter( ( item ) => !visited.has( item ) ).sort( byName ).forEach( ( item ) =>
		visit( item, 0 )
	);
	return ordered;
};
