import { For, createMemo } from "solid-js";
import { rgbOfHex } from "../../../../core/color/cssColor";
import type { Contrast } from "../../../../shared/color/colorProtocol";
import type { ColorScan, ColorUse, TextPair } from "../../../../shared/color/colorScan";
import type { ColorFormat } from "../../../../shared/preferences";
import { sendRequest } from "../../../../shared/protocol";
import { runEngineJob } from "../../../../worker/client";
import { WindowOutline } from "../../ui/chrome";
import { Check } from "../../ui/controls";
import { createColorLabels, createCopyNote } from "./pickerParts";

const sameColorDistance = 0.03;
const paletteSize = 12;
const pairCount = 12;
const visibleShare = 0.02;

type Role = "background" | "text" | "border";

const roles: readonly Role[] = [ "background", "text", "border" ];

const roleLabels: Record<Role, string> = { background: "fill", text: "text", border: "border" };

type PaletteColor = ColorUse & { shares: Record<Role, number>; score: number };

type RatedPair = TextPair & { contrast: Contrast };

export type ColorReport = { palette: PaletteColor[]; pairs: RatedPair[]; total: number };

const mergeSimilar = async ( colors: ColorUse[] ) => {
	const representatives = await runEngineJob( "clusterColors", {
		colors: colors.map( ( color ) => color.rgb ),
		threshold: sameColorDistance
	} ) ?? colors.map( ( _color, index ) => index );
	const merged = new Map<number, ColorUse>();
	colors.forEach( ( color, index ) => {
		const representative = representatives[index] ?? index;
		const into = merged.get( representative );
		if ( !into ) {
			merged.set( representative, { ...color } );
			return;
		}
		roles.forEach( ( role ) => {
			into[role] += color[role];
		} );
	} );
	return [ ...merged.values() ];
};

const paletteOf = ( colors: ColorUse[] ): PaletteColor[] => {
	const totals = Object.fromEntries(
		roles.map( (
			role
		) => [ role, colors.reduce( ( sum, color ) => sum + color[role], 0 ) || 1 ] )
	) as Record<Role, number>;
	return colors
		.map( ( color ) => {
			const shares = Object.fromEntries(
				roles.map( ( role ) => [ role, color[role] / totals[role] ] )
			) as Record<Role, number>;
			return { ...color, shares, score: Math.max( ...Object.values( shares ) ) };
		} )
		.sort( ( a, b ) => b.score - a.score )
		.slice( 0, paletteSize );
};

const ratePairs = async ( pairs: TextPair[] ): Promise<RatedPair[]> => {
	const top = [ ...pairs ].sort( ( a, b ) => b.characters - a.characters ).slice( 0, pairCount );
	const rated = await Promise.all(
		top.map( async ( pair ) => {
			const contrast = await runEngineJob( "measureContrast", {
				text: rgbOfHex( pair.text ),
				background: rgbOfHex( pair.background )
			} );
			return contrast ? [ { ...pair, contrast } ] : [];
		} )
	);
	return rated.flat();
};

export const scanPageColors = async (
	tabId: number,
	countsOpacity: boolean
): Promise<ColorReport | null> => {
	const result: ColorScan | null = await sendRequest( {
		type: "scanColors",
		tabId,
		countsOpacity
	} );
	if ( !result ) return null;
	const [ colors, pairs ] = await Promise.all( [
		mergeSimilar( result.colors ),
		ratePairs( result.pairs )
	] );
	return { palette: paletteOf( colors ), pairs, total: colors.length };
};

const verdictOf = ( ratio: number ) => {
	if ( ratio >= 7 ) return { label: "AAA", tone: "good" };
	if ( ratio >= 4.5 ) return { label: "AA", tone: "good" };
	if ( ratio >= 3 ) return { label: "Large only", tone: "warn" };
	return { label: "Fails", tone: "bad" };
};

const shareText = ( color: PaletteColor ) =>
	roles
		.filter( ( role ) => color.shares[role] >= visibleShare )
		.map( ( role ) => `${roleLabels[role]} ${Math.round( color.shares[role] * 100 )}%` )
		.join( ", " );

const PaletteRow = (
	props: { color: PaletteColor; label: string; onCopy: ( text: string ) => void }
) => (
	<button
		class="listItem paletteRow"
		title={ `Copy ${props.label}` }
		onClick={ () => props.onCopy( props.label ) }
	>
		<span class="swatch" style={ { background: props.color.hex } } />
		<span class="paletteHex">
			{ props.label }
		</span>
		<span class="muted">
			{ shareText( props.color ) }
		</span>
	</button>
);

export const PaletteWindow = (
	props: {
		report: ColorReport;
		format: ColorFormat;
		countsOpacity: boolean;
		onCountsOpacity: ( counts: boolean ) => void;
		onRescan: () => void;
	}
) => {
	const note = createCopyNote();
	const colors = createMemo( () => props.report.palette.map( ( color ) => color.rgb ) );
	const labelAt = createColorLabels( colors, () => props.format );
	return (
		<section class="group" aria-label="Palette">
			<div class="groupHeader">
				<h3 class="groupTitle">
					Palette{" "}
					<span class="muted">
						{ note.copied() ? `Copied ${note.copied()}` : props.report.total }
					</span>
				</h3>
				<div class="row yields">
					<Check
						label="Count opacity"
						checked={ props.countsOpacity }
						onChange={ props.onCountsOpacity }
					/>
					<button class="textButton" onClick={ props.onRescan }>
						Rescan
					</button>
				</div>
			</div>
			<div class="list">
				<For each={ props.report.palette }>
					{ ( color, index ) => (
						<PaletteRow
							color={ color }
							label={ labelAt( index() ) }
							onCopy={ ( text ) => void note.copy( text ) }
						/>
					) }
				</For>
			</div>
			<WindowOutline />
		</section>
	);
};

const PairRow = ( props: { pair: RatedPair; colors: string } ) => {
	const verdict = () => verdictOf( props.pair.contrast.wcag );
	return (
		<div class="contrastRow" title={ props.pair.sample }>
			<span
				class="contrastSample"
				style={ { color: props.pair.text, background: props.pair.background } }
			>
				Aa
			</span>
			<span class="contrastColors" title={ props.colors }>
				{ props.colors }
			</span>
			<span class="contrastScore">
				{ props.pair.contrast.wcag.toFixed( 2 ) }:1{" "}
				<span data-tone={ verdict().tone }>
					{ verdict().label }
				</span>
			</span>
		</div>
	);
};

export const ContrastWindow = ( props: { pairs: RatedPair[]; format: ColorFormat } ) => {
	const colors = createMemo( () =>
		props.pairs.flatMap( ( pair ) => [ rgbOfHex( pair.text ), rgbOfHex( pair.background ) ] )
	);
	const labelAt = createColorLabels( colors, () => props.format );
	const colorsOf = ( index: number ) => `${labelAt( index * 2 )} on ${labelAt( index * 2 + 1 )}`;
	const failing = () => props.pairs.filter( ( pair ) => pair.contrast.wcag < 4.5 ).length;
	return (
		<section class="group" aria-label="Text contrast">
			<h3 class="groupTitle">
				Text contrast{" "}
				<span class="muted">
					{ failing() ? `${failing()} below AA` : "all pass AA" }
				</span>
			</h3>
			<div class="contrastList">
				<For each={ props.pairs }>
					{ ( pair, index ) => <PairRow pair={ pair } colors={ colorsOf( index() ) } /> }
				</For>
			</div>
			<WindowOutline />
		</section>
	);
};
