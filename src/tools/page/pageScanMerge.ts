import type { FontUse } from "../../shared/frames/frameQueries";

export const mergeFontUses = ( lists: FontUse[][] ): FontUse[] => {
	const merged = new Map<string, FontUse>();
	for ( const use of lists.flat() ) {
		const known = merged.get( use.family );
		merged.set(
			use.family,
			known
				? {
					family: use.family,
					weights: [ ...new Set( [ ...known.weights, ...use.weights ] ) ].sort(),
					uses: known.uses + use.uses,
					isLoaded: known.isLoaded && use.isLoaded
				}
				: { ...use, weights: [ ...use.weights ] }
		);
	}
	return [ ...merged.values() ].sort( ( first, second ) => second.uses - first.uses );
};

export const mergeLayers = <Entry extends { zIndex: number }>(
	lists: Entry[][],
	maxEntries: number
): Entry[] =>
	lists.flat().sort( ( first, second ) => second.zIndex - first.zIndex ).slice( 0, maxEntries );
