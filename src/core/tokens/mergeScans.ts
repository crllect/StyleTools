import type { DocumentTokens, Framework, PageTokens, Token, TokenScan, TokenSuggestion } from "../../shared/tokens/tokens";

export type MergedToken = Token & { frames: (string | null)[]; frameLabel: string | null };

export type MergedTokenScan = Omit<TokenScan, "tokens"> & {
	tokens: MergedToken[];
	skippedFrames: number;
};

type Owned = { token: Token; document: DocumentTokens };

const sum = ( values: number[] ) => values.reduce( ( total, value ) => total + value, 0 );

const frameLabelOf = ( owners: Owned[] ) => {
	const labels = owners.flatMap( ( { document } ) =>
		document.frame === null || !document.label ? [] : [ document.label ]
	);
	return labels.length > 0 && labels.length === owners.length ? labels.join( ", " ) : null;
};

const mergedRow = ( owners: Owned[], differs: boolean ): MergedToken[] => {
	const [ first ] = owners;
	if ( !first ) return [];
	return [ {
		...first.token,
		usage: sum( owners.map( ( { token } ) => token.usage ) ),
		hiddenBy: owners.map( ( { token } ) => token.hiddenBy ).find( Boolean ) ?? null,
		frames: owners.map( ( { document } ) => document.frame ),
		frameLabel: differs ? frameLabelOf( owners ) : null
	} ];
};

const mergedTokens = ( documents: DocumentTokens[] ) => {
	const owned = documents.flatMap( ( document ) =>
		document.scan.tokens.map( ( token ) => ( { token, document } ) )
	);
	return [ ...Map.groupBy( owned, ( { token } ) => token.name ).values() ].flatMap(
		( sameName ) => {
			const byValue = Map.groupBy( sameName, ( { token } ) => token.value );
			return [ ...byValue.values() ].flatMap( ( owners ) =>
				mergedRow( owners, byValue.size > 1 )
			);
		}
	);
};

const mergedSuggestions = ( documents: DocumentTokens[] ): TokenSuggestion[] => {
	const all = documents.flatMap( ( { scan } ) => scan.suggestions );
	return [ ...Map.groupBy( all, ( { value } ) => value ).values() ]
		.flatMap( ( [ first, ...rest ] ) =>
			first
				? [ {
					...first,
					names: [ ...new Set( [ first, ...rest ].flatMap( ( { names } ) => names ) ) ],
					usage: sum( [ first, ...rest ].map( ( { usage } ) => usage ) )
				} ]
				: []
		)
		.sort( ( first, second ) => second.usage - first.usage );
};

const mergedUses = ( documents: DocumentTokens[] ) => {
	const uses = new Map<string, number>();
	for ( const { scan } of documents ) {
		for ( const [ name, count ] of Object.entries( scan.usesByName ) ) {
			uses.set( name, ( uses.get( name ) ?? 0 ) + count );
		}
	}
	return Object.fromEntries( uses );
};

export const mergeTokenScans = (
	{ url, documents, skippedFrames }: PageTokens
): MergedTokenScan => ( {
	url,
	frameworks: [ ...new Set<Framework>( documents.flatMap( ( { scan } ) => scan.frameworks ) ) ],
	tokens: mergedTokens( documents ),
	usesByName: mergedUses( documents ),
	suggestions: mergedSuggestions( documents ),
	unreadableSheets: sum( documents.map( ( { scan } ) => scan.unreadableSheets ) ),
	capped: documents.some( ( { scan } ) => scan.capped ),
	skippedFrames
} );

export const documentOf = ( page: PageTokens | null, frame: string | null ) =>
	page?.documents.find( ( document ) => document.frame === frame ) ?? null;

export const plainTokenOf = ( { frames, frameLabel, ...token }: MergedToken ): Token => token;
