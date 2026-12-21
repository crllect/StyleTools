import { allElements } from "../../core/frames/shadowRoots";
import { shortNameOf } from "../../core/selectors/selector";
import type { FontUse } from "../../shared/frames/frameQueries";

export type {
	FontUse
};

type IsExcluded = ( element: Element ) => boolean;

export type ElementEntry = { element: Element; label: string };

export type LayerEntry = ElementEntry & { zIndex: number };

const maxScannedElements = 4000;
const maxListedElements = 40;

const scannedElements = ( isExcluded: IsExcluded ) =>
	allElements()
		.filter( ( element ) => !isExcluded( element ) )
		.slice( 0, maxScannedElements );

const primaryFamilyOf = ( fontFamily: string ) =>
	( fontFamily.split( "," )[0] ?? "" ).trim().replace( /^["']|["']$/g, "" );

export const findFonts = ( isExcluded: IsExcluded ): FontUse[] => {
	const uses = new Map<string, { weights: Set<string>; uses: number }>();
	for ( const element of scannedElements( isExcluded ) ) {
		if ( !element.textContent?.trim() ) continue;
		const style = getComputedStyle( element );
		const family = primaryFamilyOf( style.fontFamily );
		const use = uses.get( family ) ?? { weights: new Set<string>(), uses: 0 };
		use.weights.add( style.fontWeight );
		use.uses++;
		uses.set( family, use );
	}
	return [ ...uses ]
		.map( ( [ family, use ] ) => ( {
			family,
			weights: [ ...use.weights ].sort(),
			uses: use.uses,
			isLoaded: document.fonts.check( `16px "${family}"` )
		} ) )
		.sort( ( first, second ) => second.uses - first.uses );
};

export const findLayers = ( isExcluded: IsExcluded ): LayerEntry[] =>
	scannedElements( isExcluded )
		.map( ( element ) => ( { element, zIndex: Number( getComputedStyle( element ).zIndex ) } ) )
		.filter( ( { zIndex } ) => Number.isFinite( zIndex ) )
		.sort( ( first, second ) => second.zIndex - first.zIndex )
		.slice( 0, maxListedElements )
		.map( ( { element, zIndex } ) => ( {
			element,
			zIndex,
			label: `${zIndex}  ${shortNameOf( element )}`
		} ) );

export const findOverflowingElements = ( isExcluded: IsExcluded ): ElementEntry[] => {
	const viewportWidth = document.documentElement.clientWidth;
	const overflowing = scannedElements( isExcluded ).filter( ( element ) => {
		const { left, right, width } = element.getBoundingClientRect();
		return width > 0 && ( right > viewportWidth + 1 || left + window.scrollX < -1 );
	} );
	return overflowing
		.filter( ( element ) =>
			!overflowing.some( ( other ) => other !== element && element.contains( other ) )
		)
		.slice( 0, maxListedElements )
		.map( ( element ) => {
			const excess = Math.round( element.getBoundingClientRect().right - viewportWidth );
			return { element, label: `${shortNameOf( element )}  ${excess}px past the edge` };
		} );
};
