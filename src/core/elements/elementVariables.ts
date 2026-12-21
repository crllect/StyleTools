import type { ElementVariable } from "../../shared/properties";
import { walkStyleSheets } from "../styles/styleSheets";
import { nestedByReference, parentNameOf } from "../styles/variableTree";
import type { Cascade } from "../styles/winningDeclaration";
import { createCascade } from "../styles/winningDeclaration";

type Cache = { cascade: Cascade; sheetCount: number; readAt: number };

const maxAgeMs = 10_000;
const referenceNames = /var\(\s*(--[\w-]+)/g;

const sheetCount = () => document.styleSheets.length + document.adoptedStyleSheets.length;

export const createElementVariables = (
	isEdited: ( element: Element, name: string ) => boolean = () => false
) => {
	let cache: Cache | null = null;
	let preparing: Promise<void> | null = null;

	const isReady = () =>
		cache !== null && cache.sheetCount === sheetCount() && Date.now() - cache.readAt < maxAgeMs;

	const prepare = () => {
		preparing ??= walkStyleSheets()
			.then( ( { rules } ) => {
				cache = {
					cascade: createCascade( rules ),
					sheetCount: sheetCount(),
					readAt: Date.now()
				};
			} )
			.finally( () => preparing = null );
		return preparing;
	};

	const namesOn = ( element: Element, cascade: Cascade ) => {
		const names = new Set<string>();
		for ( const { property, value } of cascade.declarationsOn( element ) ) {
			if ( property.startsWith( "--" ) ) names.add( property );
			for ( const [ , name = "" ] of value.matchAll( referenceNames ) ) names.add( name );
		}
		return names;
	};

	const of = ( element: Element ): ElementVariable[] => {
		if ( !cache ) return [];
		const { cascade } = cache;
		const names = namesOn( element, cascade );
		const declared = ( name: string ) => cascade.declarationFor( element, name );
		const queue = [ ...names ];
		while ( queue.length > 0 ) {
			const parent = parentNameOf( declared( queue.pop() ?? "" )?.value ?? "" );
			if ( parent && !names.has( parent ) ) {
				names.add( parent );
				queue.push( parent );
			}
		}
		const style = getComputedStyle( element );
		const variables = [ ...names ].map( ( name ): ElementVariable => {
			const winner = declared( name );
			return {
				name,
				value: style.getPropertyValue( name ).trim(),
				declared: winner?.value ?? "",
				definedIn: winner ? { selector: winner.selector, source: winner.source } : null,
				depth: 0,
				edited: isEdited( element, name )
			};
		} );
		return nestedByReference( variables, ( variable ) => variable.declared ).map(
			( { item, depth } ) => ( { ...item, depth } )
		);
	};

	return { of, prepare, isReady, cascade: () => cache?.cascade ?? null };
};
