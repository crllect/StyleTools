export type ElementBox = [ left: number, top: number, width: number, height: number ];

export type PageElement = {
	parent: number;
	tag: string;
	signature: string;
	label: string;
	box: ElementBox;
	style: number;
	text: string;
};

export type PageElements = {
	properties: string[];
	styles: string[][];
	elements: PageElement[];
	truncated: boolean;
};

export type ElementChangeKind = "added" | "removed" | "restyled" | "resized" | "text" | "moved";

export type StyleChange = { property: string; before: string; after: string };

export type ElementChange = {
	kind: ElementChangeKind;
	label: string;
	path: string;
	box: ElementBox;
	styles: StyleChange[];
	detail: string;
};

export type RuleText = { key: string; text: string };

export type RuleChangeKind = "added" | "removed" | "changed";

export type RuleChange = { kind: RuleChangeKind; key: string; before: string; after: string };

export const emptyElements: PageElements = {
	properties: [],
	styles: [],
	elements: [],
	truncated: false
};

const positionTolerance = 1;
const shownPathDepth = 4;

const kindOrder: ElementChangeKind[] = [
	"added",
	"removed",
	"restyled",
	"resized",
	"text",
	"moved"
];

type Tree = { page: PageElements; children: Map<number, number[]> };

const treeOf = ( page: PageElements ): Tree => {
	const children = new Map<number, number[]>();
	page.elements.forEach( ( { parent }, index ) => {
		children.set( parent, [ ...children.get( parent ) ?? [], index ] );
	} );
	return { page, children };
};

const commonSubsequence = <Item>(
	first: Item[],
	second: Item[],
	isSame: ( a: Item, b: Item ) => boolean
): [ Item, Item ][] => {
	const lengths = Array.from(
		{ length: first.length + 1 },
		() => new Uint32Array( second.length + 1 )
	);
	for ( let i = first.length - 1; i >= 0; i-- ) {
		const row = lengths[i] ?? new Uint32Array();
		const below = lengths[i + 1] ?? new Uint32Array();
		for ( let j = second.length - 1; j >= 0; j-- ) {
			row[j] = isSame( first[i] as Item, second[j] as Item )
				? ( below[j + 1] ?? 0 ) + 1
				: Math.max( below[j] ?? 0, row[j + 1] ?? 0 );
		}
	}
	const pairs: [ Item, Item ][] = [];
	let i = 0;
	let j = 0;
	while ( i < first.length && j < second.length ) {
		if ( isSame( first[i] as Item, second[j] as Item ) ) {
			pairs.push( [ first[i] as Item, second[j] as Item ] );
			i++;
			j++;
		} else if ( ( lengths[i + 1]?.[j] ?? 0 ) >= ( lengths[i]?.[j + 1] ?? 0 ) ) i++;
		else j++;
	}
	return pairs;
};

const matchChildren = ( before: Tree, after: Tree, earlier: number[], later: number[] ) => {
	const element = ( tree: Tree, index: number ) => tree.page.elements[index];
	const bySignature = commonSubsequence(
		earlier,
		later,
		( a, b ) => element( before, a )?.signature === element( after, b )?.signature
	);
	const matchedBefore = new Set( bySignature.map( ( [ a ] ) => a ) );
	const matchedAfter = new Set( bySignature.map( ( [ , b ] ) => b ) );
	const byTag = commonSubsequence(
		earlier.filter( ( index ) => !matchedBefore.has( index ) ),
		later.filter( ( index ) => !matchedAfter.has( index ) ),
		( a, b ) => element( before, a )?.tag === element( after, b )?.tag
	);
	const pairs = [ ...bySignature, ...byTag ];
	const pairedBefore = new Set( pairs.map( ( [ a ] ) => a ) );
	const pairedAfter = new Set( pairs.map( ( [ , b ] ) => b ) );
	return {
		pairs: pairs.sort( ( [ , first ], [ , second ] ) => first - second ),
		removed: earlier.filter( ( index ) => !pairedBefore.has( index ) ),
		added: later.filter( ( index ) => !pairedAfter.has( index ) )
	};
};

const differs = ( first: number, second: number ) => Math.abs( first - second ) > positionTolerance;

const sizeText = ( [ , , width, height ]: ElementBox ) => `${width} x ${height}`;

const sameProperties = ( before: PageElements, after: PageElements ) =>
	before.properties.length === after.properties.length
	&& before.properties.every( ( property, index ) => after.properties[index] === property );

type Placed = { element: PageElement; parent: PageElement | null; path: string };

const offsetOf = ( { element, parent }: Placed ) => ( {
	left: element.box[0] - ( parent?.box[0] ?? 0 ),
	top: element.box[1] - ( parent?.box[1] ?? 0 )
} );

const styleChangesOf = (
	properties: string[],
	before: string[],
	after: string[]
): StyleChange[] =>
	properties.flatMap( ( property, index ) => {
		const was = before[index] ?? "";
		const is = after[index] ?? "";
		return was === is ? [] : [ { property, before: was, after: is } ];
	} );

const changesBetween = (
	properties: string[],
	before: Placed & { styles: string[] },
	after: Placed & { styles: string[] }
): ElementChange[] => {
	const change = (
		kind: ElementChangeKind,
		detail: string,
		styles: StyleChange[] = []
	): ElementChange => ( {
		kind,
		label: after.element.label,
		path: after.path,
		box: after.element.box,
		styles,
		detail
	} );
	const changes: ElementChange[] = [];
	const styles = styleChangesOf( properties, before.styles, after.styles );
	if ( styles.length > 0 ) {
		changes.push(
			change( "restyled", styles.map( ( { property } ) => property ).join( ", " ), styles )
		);
	}
	const [ , , beforeWidth, beforeHeight ] = before.element.box;
	const [ , , afterWidth, afterHeight ] = after.element.box;
	if ( differs( beforeWidth, afterWidth ) || differs( beforeHeight, afterHeight ) ) {
		changes.push(
			change(
				"resized",
				`${sizeText( before.element.box )} to ${sizeText( after.element.box )}`
			)
		);
	}
	if ( before.element.text !== after.element.text ) {
		changes.push( change( "text", `"${before.element.text}" to "${after.element.text}"` ) );
	}
	const was = offsetOf( before );
	const is = offsetOf( after );
	if ( differs( was.left, is.left ) || differs( was.top, is.top ) ) {
		changes.push(
			change(
				"moved",
				`${Math.round( is.left - was.left )}, ${Math.round( is.top - was.top )}`
			)
		);
	}
	return changes;
};

const pathWith = ( parentPath: string, label: string ) =>
	[ ...parentPath.split( " > " ).filter( Boolean ), label ].slice( -shownPathDepth ).join(
		" > "
	);

export const diffElements = ( before: PageElements, after: PageElements ): ElementChange[] => {
	const earlier = treeOf( before );
	const later = treeOf( after );
	const properties = sameProperties( before, after ) ? after.properties : [];
	const changes: ElementChange[] = [];
	const placedOf = (
		tree: Tree,
		index: number,
		parent: PageElement | null,
		parentPath: string
	) => {
		const element = tree.page.elements[index] as PageElement;
		return {
			element,
			parent,
			path: pathWith( parentPath, element.label ),
			styles: tree.page.styles[element.style] ?? []
		};
	};
	const whole = ( kind: "added" | "removed", placed: Placed ): ElementChange => ( {
		kind,
		label: placed.element.label,
		path: placed.path,
		box: placed.element.box,
		styles: [],
		detail: sizeText( placed.element.box )
	} );
	const visit = (
		beforeParent: number,
		afterParent: number,
		parents: { before: PageElement | null; after: PageElement | null },
		parentPath: string
	) => {
		const { pairs, removed, added } = matchChildren(
			earlier,
			later,
			earlier.children.get( beforeParent ) ?? [],
			later.children.get( afterParent ) ?? []
		);
		added.forEach( ( index ) =>
			changes.push( whole( "added", placedOf( later, index, parents.after, parentPath ) ) )
		);
		removed.forEach( ( index ) =>
			changes.push(
				whole( "removed", placedOf( earlier, index, parents.before, parentPath ) )
			)
		);
		for ( const [ beforeIndex, afterIndex ] of pairs ) {
			const was = placedOf( earlier, beforeIndex, parents.before, parentPath );
			const is = placedOf( later, afterIndex, parents.after, parentPath );
			changes.push( ...changesBetween( properties, was, is ) );
			visit(
				beforeIndex,
				afterIndex,
				{ before: was.element, after: is.element },
				is.path
			);
		}
	};
	visit( -1, -1, { before: null, after: null }, "" );
	return changes.sort( ( first, second ) =>
		kindOrder.indexOf( first.kind ) - kindOrder.indexOf( second.kind )
	);
};

export const diffRules = ( before: RuleText[], after: RuleText[] ): RuleChange[] => {
	const textsOf = ( rules: RuleText[] ) => {
		const byKey = new Map<string, string[]>();
		for ( const { key, text } of rules ) byKey.set( key, [ ...byKey.get( key ) ?? [], text ] );
		return byKey;
	};
	const earlier = textsOf( before );
	const later = textsOf( after );
	const changes: RuleChange[] = [];
	for ( const key of new Set( [ ...earlier.keys(), ...later.keys() ] ) ) {
		const was = earlier.get( key ) ?? [];
		const is = later.get( key ) ?? [];
		const removed = was.filter( ( text ) => !is.includes( text ) );
		const added = is.filter( ( text ) => !was.includes( text ) );
		const paired = Math.min( removed.length, added.length );
		for ( let index = 0; index < paired; index++ ) {
			changes.push( {
				kind: "changed",
				key,
				before: removed[index] ?? "",
				after: added[index] ?? ""
			} );
		}
		removed.slice( paired ).forEach( ( text ) =>
			changes.push( { kind: "removed", key, before: text, after: "" } )
		);
		added.slice( paired ).forEach( ( text ) =>
			changes.push( { kind: "added", key, before: "", after: text } )
		);
	}
	return changes;
};
