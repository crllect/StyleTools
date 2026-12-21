import { createEffect, createMemo, createSignal } from "solid-js";
import { documentOf, mergeTokenScans } from "../../core/tokens/mergeScans";
import type { TokenProperty } from "../../shared/properties";
import { sendRequest } from "../../shared/protocol";
import type { PageTokens, Token } from "../../shared/tokens/tokens";
import type { TabConnection } from "./connection";

export type TokenStore = ReturnType<typeof createTokenStore>;

export type TokenMatchKind = "color" | "fontSize" | "radius";

const kindOfProperty: Record<TokenProperty, TokenMatchKind> = {
	"background-color": "color",
	"border-color": "color",
	color: "color",
	"font-size": "fontSize",
	"border-radius": "radius"
};

const pixelGroups: Record<Exclude<TokenMatchKind, "color">, string[]> = {
	fontSize: [ "text" ],
	radius: [ "radius", "rounded" ]
};

const byUsage = ( first: Token, second: Token ) => second.usage - first.usage;

const isVisible = ( token: Token ) => token.hiddenBy === null;

export const createTokenStore = () => {
	const [ page, setPage ] = createSignal<PageTokens | null>( null );
	const [ isScanning, setScanning ] = createSignal( false );
	const scan = createMemo( () => {
		const current = page();
		return current ? mergeTokenScans( current ) : null;
	} );

	const load = async ( tabId: number, url: string, force = false ) => {
		if ( isScanning() || ( !force && page()?.url === url ) ) return;
		setScanning( true );
		setPage( await sendRequest( { type: "scanTokens", tabId } ) );
		setScanning( false );
	};

	const visibleTokens = () => scan()?.tokens.filter( isVisible ) ?? [];

	const tokensIn = ( frame: string | null ) =>
		documentOf( page(), frame )?.scan.tokens.filter( isVisible ) ?? [];

	const matchFor = (
		property: TokenProperty,
		value: string | number,
		preferred: string[],
		frame: string | null
	) => {
		const kind = kindOfProperty[property];
		const candidates = tokensIn( frame ).filter( ( token ) => {
			if ( kind === "color" ) {
				return token.hex !== null && token.hex === String( value ).toLowerCase();
			}
			const [ category = "" ] = token.path;
			return pixelGroups[kind].includes( category ) && token.pixels === value;
		} );
		const rankOf = ( token: Token ) => {
			const rank = preferred.indexOf( token.name );
			return rank === -1 ? Number.POSITIVE_INFINITY : rank;
		};
		return candidates
			.sort( ( first, second ) =>
				rankOf( first ) - rankOf( second ) || byUsage( first, second )
			)[0] ?? null;
	};

	const usesOf = ( name: string, frame: string | null ) => {
		const document = documentOf( page(), frame );
		return document ? document.scan.usesByName[name] ?? 0 : null;
	};

	const askedFrames = new Set<string>();

	const isUnscanned = ( frame: string | null ) => {
		if ( frame === null || askedFrames.has( frame ) || documentOf( page(), frame ) ) {
			return false;
		}
		askedFrames.add( frame );
		return true;
	};

	const followSelection = ( connection: TabConnection, isWanted: () => boolean = () => false ) =>
		createEffect( () => {
			const status = connection.status();
			const selection = connection.selection();
			if ( !status?.scriptable ) return;
			if ( isWanted() || ( selection && status.layerActive ) ) {
				const frame = selection?.tree.selected.frame ?? null;
				void load( status.tabId, status.url, isUnscanned( frame ) );
			}
		} );

	return { scan, isScanning, load, visibleTokens, matchFor, usesOf, followSelection };
};
