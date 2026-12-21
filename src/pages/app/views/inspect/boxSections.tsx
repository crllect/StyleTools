import { For, Index, Show } from "solid-js";
import type { LengthUnit } from "../../../../core/elements/units";
import { formatLengthIn, roundTo } from "../../../../core/elements/units";
import type { AppearanceProperties, Border, BorderSide, BoxProperties, BoxShadow, Corners, CssSides, Declaration, Distances, FlexProperties, GridProperties, LayoutProperties, PositionProperties, Sides, TextProperties, TokenProperty } from "../../../../shared/properties";
import { shorthandOf } from "../../../../shared/properties";
import type { Lengths } from "../../ui/fields";
import { Field, Group, Swatch, TokenChip } from "../../ui/fields";
import { ContrastField } from "./elementSections";
import type { SideNotes } from "./sideValues";
import { differingCss, sideValuesOf } from "./sideValues";

export type TokenFor = ( property: TokenProperty, value: string | number ) => string | null;

const sideNames = [ "top", "right", "bottom", "left" ] as const;
const unsetSizes = [ "auto", "none", "0px", "" ];

const sentenceCase = ( property: string ) =>
	`${property.charAt( 0 ).toUpperCase()}${property.slice( 1 ).replaceAll( "-", " " )}`;

const isSetSize = ( value: string ) => !unsetSizes.includes( value );

const DeclarationFields = ( props: { declarations: Declaration[]; lengths: Lengths } ) => (
	<For each={ props.declarations }>
		{ ( { property, value } ) => (
			<Field label={ sentenceCase( property ) }>
				{ props
					.lengths
					.css( value ) }
			</Field>
		) }
	</For>
);

const MutedCss = ( props: { css: string | null; lengths: Lengths } ) => (
	<Show when={ props.css }>
		{ ( css ) => (
			<>
				{ " (" }
				<span class="muted">
					{ props.lengths.css( css() ) }
				</span>
				{ ")" }
			</>
		) }
	</Show>
);

const SizeField = (
	props: { label: string; pixels: number; css: string; lengths: Lengths }
) => (
	<Field label={ props.label } hint="Border box, then the computed CSS value">
		{ props.lengths.length( props.pixels ) }
		<MutedCss css={ differingCss( props.css, props.pixels ) } lengths={ props.lengths } />
	</Field>
);

const SidesField = (
	props: {
		label: string;
		used: Sides;
		css: CssSides;
		lengths: Lengths;
		notes?: SideNotes;
	}
) => {
	const values = () => sideValuesOf( props.used, props.css, props.notes );
	return (
		<Field
			label={ props.label }
			hint="Top, right, bottom, left, then the CSS value if it differs"
		>
			<Index each={ values() }>
				{ ( value, index ) => (
					<>
						{ index > 0 ? ", " : "" }
						{ props.lengths.length( value().pixels ) }
						<MutedCss css={ value().css } lengths={ props.lengths } />
						<Show when={ value().note }>
							{ " " }
							<span class="muted">
								{ value().note }
							</span>
						</Show>
					</>
				) }
			</Index>
		</Field>
	);
};

const LimitField = (
	props: { label: string; value: string; used: number; authored: number; lengths: Lengths }
) => {
	const limits = () => {
		const limit = parseFloat( props.value );
		return Number.isFinite( limit )
			&& Math.abs( props.used - limit ) < 0.5
			&& !( Math.abs( props.authored - props.used ) <= 0.5 );
	};
	return (
		<Show when={ isSetSize( props.value ) }>
			<Field
				label={ props
					.label }
			>
				{ props
					.lengths
					.css(
						props
							.value
					) }
				<Show when={ limits() }>
					{ " " }
					<span class="muted">
						limits { props.label.split( " " )[1] }
					</span>
				</Show>
			</Field>
		</Show>
	);
};

export const BoxGroup = (
	props: { box: BoxProperties; distances: Distances; lengths: Lengths }
) => (
	<Group title="Box">
		<SizeField
			label="Width"
			pixels={ props.box.width }
			css={ props.box.cssWidth }
			lengths={ props.lengths }
		/>
		<SizeField
			label="Height"
			pixels={ props.box.height }
			css={ props.box.cssHeight }
			lengths={ props.lengths }
		/>
		<LimitField
			label="Min width"
			value={ props.box.minWidth }
			used={ props.box.width }
			authored={ parseFloat( props.box.cssWidth ) }
			lengths={ props.lengths }
		/>
		<LimitField
			label="Max width"
			value={ props.box.maxWidth }
			used={ props.box.width }
			authored={ parseFloat( props.box.cssWidth ) }
			lengths={ props.lengths }
		/>
		<LimitField
			label="Min height"
			value={ props.box.minHeight }
			used={ props.box.height }
			authored={ parseFloat( props.box.cssHeight ) }
			lengths={ props.lengths }
		/>
		<LimitField
			label="Max height"
			value={ props.box.maxHeight }
			used={ props.box.height }
			authored={ parseFloat( props.box.cssHeight ) }
			lengths={ props.lengths }
		/>
		<SidesField
			label="Margin"
			used={ props.box.margin }
			css={ props.box.cssMargin }
			lengths={ props.lengths }
			notes={ {
				top: props.distances.collapsed.top ? "collapsed" : undefined,
				bottom: props.distances.collapsed.bottom ? "collapsed" : undefined
			} }
		/>
		<SidesField
			label="Padding"
			used={ props.box.padding }
			css={ props.box.cssPadding }
			lengths={ props.lengths }
		/>
		<Field label="Box sizing">
			{ props.box.boxSizing }
		</Field>
	</Group>
);

export const PositionGroup = ( props: { position: PositionProperties; lengths: Lengths } ) => (
	<Show when={ props.position.position !== "static" || props.position.transform.length > 0 }>
		<Group title="Position">
			<Field label="Position">
				{ props
					.position
					.position }
			</Field>
			<Show
				when={ props
					.position
					.inset }
			>
				{ ( inset ) => (
					<SidesField
						label="Inset"
						used={ props
							.position
							.usedInset
							?? { top: 0, right: 0, bottom: 0, left: 0 } }
						css={ inset() }
						lengths={ props.lengths }
					/>
				) }
			</Show>
			<DeclarationFields
				declarations={ props
					.position
					.transform }
				lengths={ props
					.lengths }
			/>
		</Group>
	</Show>
);

const gapText = ( gap: LayoutProperties["gap"], lengths: Lengths ) =>
	gap ? lengths.css( shorthandOf( [ gap.row, gap.column ] ) ) : null;

const GapField = ( props: { layout: LayoutProperties; lengths: Lengths } ) => (
	<Show when={ gapText( props.layout.gap, props.lengths ) }>
		{ ( gap ) => (
			<Field label="Gap" hint="Row, column">
				{ gap() }
			</Field>
		) }
	</Show>
);

const FlexFields = ( props: { flex: FlexProperties } ) => (
	<>
		<Field label="Direction">
			{ props.flex.direction }
		</Field>
		<Field label="Wrap">
			{ props.flex.wrap }
		</Field>
		<Field label="Justify content">
			{ props.flex.justifyContent }
		</Field>
		<Field label="Align items">
			{ props.flex.alignItems }
		</Field>
	</>
);

const GridFields = ( props: { grid: GridProperties; css: Lengths["css"] } ) => (
	<>
		<Field label="Columns">
			{ props.css( props.grid.columns ) }
		</Field>
		<Field label="Rows">
			{ props.css( props.grid.rows ) }
		</Field>
		<Field label="Justify items">
			{ props.grid.justifyItems }
		</Field>
		<Field label="Align items">
			{ props.grid.alignItems }
		</Field>
	</>
);

export const LayoutGroup = ( props: { layout: LayoutProperties; lengths: Lengths } ) => (
	<Group title="Layout">
		<Field label="Display">
			{ props.layout.display }
		</Field>
		<Show when={ props.layout.flex }>
			{ ( flex ) => <FlexFields flex={ flex() } /> }
		</Show>
		<Show when={ props.layout.grid }>
			{ ( grid ) => <GridFields grid={ grid() } css={ props.lengths.css } /> }
		</Show>
		<GapField layout={ props.layout } lengths={ props.lengths } />
		<DeclarationFields declarations={ props.layout.item } lengths={ props.lengths } />
	</Group>
);

const ColorValue = (
	props: { hex: string; opacity: number; token: string | null; text?: string }
) => (
	<>
		<Show when={ props.text }>
			{ ( text ) => (
				<span>
					{ text() }
				</span>
			) }
		</Show>
		<Swatch hex={ props.hex } opacity={ props.opacity } />
		<TokenChip name={ props.token } />
	</>
);

export const BackgroundGroup = (
	props: { background: AppearanceProperties["background"]; tokenFor: TokenFor }
) => (
	<Show when={ props.background.color || props.background.images.length > 0 }>
		<Group title="Background">
			<Show when={ props.background.color }>
				{ ( color ) => (
					<Field label="Color">
						<ColorValue
							hex={ color().hex }
							opacity={ color().opacity }
							token={ props.tokenFor( "background-color", color().hex ) }
						/>
					</Field>
				) }
			</Show>
			<For each={ props.background.images }>
				{ ( image ) => (
					<Field label="Image">
						<span class="clip" title={ image }>
							{ image }
						</span>
					</Field>
				) }
			</For>
		</Group>
	</Show>
);

const isSameSide = ( first: BorderSide, second: BorderSide ) =>
	first.width === second.width
	&& first.style === second.style
	&& first.hex === second.hex
	&& first.opacity === second.opacity;

const BorderSideField = (
	props: { label: string; side: BorderSide; lengths: Lengths; tokenFor: TokenFor }
) => (
	<Field label={ props.label }>
		<ColorValue
			hex={ props.side.hex }
			opacity={ props.side.opacity }
			token={ props.tokenFor( "border-color", props.side.hex ) }
			text={ `${props.lengths.length( props.side.width )} ${props.side.style}` }
		/>
	</Field>
);

type BorderProps = { border: Border; lengths: Lengths; tokenFor: TokenFor };

const isUniformBorder = ( border: Border ) =>
	sideNames.every( ( side ) => isSameSide( border[side], border.top ) );

const drawnSidesOf = ( border: Border ) => sideNames.filter( ( side ) => border[side].width > 0 );

const BorderSides = ( props: BorderProps ) => (
	<For each={ drawnSidesOf( props.border ) }>
		{ ( side ) => (
			<BorderSideField
				label={ sentenceCase( side ) }
				side={ props.border[side] }
				lengths={ props.lengths }
				tokenFor={ props.tokenFor }
			/>
		) }
	</For>
);

const BorderFields = ( props: BorderProps ) => (
	<Show when={ isUniformBorder( props.border ) } fallback={ <BorderSides { ...props } /> }>
		<BorderSideField
			label="Border"
			side={ props
				.border
				.top }
			lengths={ props
				.lengths }
			tokenFor={ props
				.tokenFor }
		/>
	</Show>
);

export const BorderGroup = (
	props: { border: Border | null; lengths: Lengths; tokenFor: TokenFor }
) => (
	<Show when={ props.border }>
		{ ( border ) => (
			<Group title="Border">
				<BorderFields
					border={ border() }
					lengths={ props.lengths }
					tokenFor={ props.tokenFor }
				/>
			</Group>
		) }
	</Show>
);

const cornersText = ( corners: Corners, { length }: Lengths ) => {
	const values = [ corners.topLeft, corners.topRight, corners.bottomRight, corners.bottomLeft ];
	return values.every( ( value ) => value === values[0] )
		? length( values[0] ?? 0 )
		: values.map( length ).join( ", " );
};

const uniformRadius = ( { topLeft, topRight, bottomRight, bottomLeft }: Corners ) =>
	[ topRight, bottomRight, bottomLeft ].every( ( corner ) => corner === topLeft )
		? topLeft
		: null;

const shadowText = ( { x, y, blur, spread, inset }: BoxShadow, { length }: Lengths ) =>
	`${[ x, y, blur, spread ].map( length ).join( " " )}${inset ? " inset" : ""}`;

const ShadowField = ( props: { shadow: BoxShadow; lengths: Lengths } ) => (
	<Field label="Box shadow" hint="X, y, blur, spread">
		<ColorValue
			hex={ props
				.shadow
				.hex }
			opacity={ props
				.shadow
				.opacity }
			token={ null }
			text={ shadowText(
				props
					.shadow,
				props
					.lengths
			) }
		/>
	</Field>
);

const KeywordField = ( props: { label: string; value: string; initial: string } ) => (
	<Show when={ props.value !== props.initial }>
		<Field
			label={ props
				.label }
		>
			{ props
				.value }
		</Field>
	</Show>
);

export const AppearanceGroup = (
	props: { appearance: AppearanceProperties; lengths: Lengths; tokenFor: TokenFor }
) => {
	const radiusToken = () => {
		const radius = uniformRadius( props.appearance.radius );
		return radius === null ? null : props.tokenFor( "border-radius", radius );
	};
	return (
		<Group title="Appearance">
			<Field label="Opacity">
				{ roundTo( props.appearance.opacity, 2 ) }
			</Field>
			<Field label="Border radius" hint="Top left, top right, bottom right, bottom left">
				{ cornersText( props.appearance.radius, props.lengths ) }
				<TokenChip name={ radiusToken() } />
			</Field>
			<KeywordField label="Overflow" value={ props.appearance.overflow } initial="visible" />
			<KeywordField
				label="Mix blend mode"
				value={ props.appearance.mixBlendMode }
				initial="normal"
			/>
			<For each={ props.appearance.boxShadow }>
				{ ( shadow ) => <ShadowField shadow={ shadow } lengths={ props.lengths } /> }
			</For>
			<Show when={ props.appearance.filter !== "none" }>
				<Field label="Filter">
					{ props.lengths.css( props.appearance.filter ) }
				</Field>
			</Show>
			<Show when={ props.appearance.backdropFilter !== "none" }>
				<Field label="Backdrop filter">
					{ props.lengths.css( props.appearance.backdropFilter ) }
				</Field>
			</Show>
		</Group>
	);
};

const lengthOrNormal = ( value: number | "normal", lengths: Lengths ) =>
	value === "normal" ? value : lengths.length( value );

const lineHeightText = ( text: TextProperties, lengths: Lengths ) =>
	text.lineHeight === "normal"
		? "normal"
		: `${lengths.length( text.lineHeight )} (${roundTo( text.lineHeight / text.fontSize, 2 )})`;

export const TextGroup = (
	props: {
		text: TextProperties;
		lengths: Lengths;
		lengthUnit: LengthUnit;
		rootFontSize: number;
		tokenFor: TokenFor;
	}
) => {
	const fontSize = () =>
		formatLengthIn( props.text.fontSize, props.lengthUnit, {
			root: props.rootFontSize,
			element: props.text.parentFontSize
		} );
	return (
		<Group title="Text">
			<Field label="Font family">
				{ props.text.fontFamily }
			</Field>
			<Field label="Font weight">
				{ props.text.fontWeight }
			</Field>
			<Field label="Font size">
				{ fontSize() }
				<TokenChip name={ props.tokenFor( "font-size", props.text.fontSize ) } />
			</Field>
			<Field label="Line height">
				{ lineHeightText( props.text, props.lengths ) }
			</Field>
			<Field label="Letter spacing">
				{ lengthOrNormal( props.text.letterSpacing, props.lengths ) }
			</Field>
			<Field label="Text align">
				{ props.text.align }
			</Field>
			<KeywordField label="Text transform" value={ props.text.transform } initial="none" />
			<KeywordField label="Text decoration" value={ props.text.decoration } initial="none" />
			<Field label="Color">
				<ColorValue
					hex={ props.text.hex }
					opacity={ props.text.opacity }
					token={ props.tokenFor( "color", props.text.hex ) }
				/>
			</Field>
			<ContrastField
				text={ props.text.seenHex ?? props.text.hex }
				background={ props.text.backgroundHex }
			/>
			<p class="preview">
				{ props.text.preview }
			</p>
		</Group>
	);
};
