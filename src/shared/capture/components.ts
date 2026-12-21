import type { MotionSource } from "../motion/motionSources";
import type { Sides } from "../properties";
import type { CaptureAnimation } from "./captureAnimations";
import type { InteractivePreview } from "./interactivePreview";
import { nestedRulesCss } from "./nestedCss";

export const componentStates = [ "default", "hover", "focus", "pressed", "disabled" ] as const;

export type ComponentState = typeof componentStates[number];

export const stateLabels: Record<ComponentState, string> = {
	default: "Default",
	hover: "Hover",
	focus: "Focus",
	pressed: "Pressed",
	disabled: "Disabled"
};

export const stateLayers: Partial<Record<ComponentState, ComponentState>> = { pressed: "hover" };

export const layeredStatesOf = ( state: ComponentState ): ComponentState[] => {
	const base = stateLayers[state];
	return base ? [ ...layeredStatesOf( base ), state ] : [ state ];
};

export type StyleRule = {
	state: ComponentState;
	className: string;
	pseudoElement: string;
	declarations: string[];
	selfState?: string;
};

export const isBaseRule = ( rule: StyleRule ) =>
	rule.state === "default" && rule.pseudoElement === "" && !rule.selfState;

export const changesInState = ( rule: StyleRule ) =>
	rule.pseudoElement === "" && ( rule.state !== "default" || Boolean( rule.selfState ) );

export type PartBox = {
	name: string;
	className: string;
	left: number;
	top: number;
	width: number;
	height: number;
};

export type Anatomy = {
	width: number;
	height: number;
	padding: Sides;
	gap: number | null;
	radius: number;
	parts: PartBox[];
};

export type VariantPart = { className: string; declarations: string[] };

export type Variant = {
	name: string;
	modifier: string;
	count: number;
	text: string;
	declarations: string[];
	parts: VariantPart[];
};

export const variantDeclarationsOf = ( { declarations, parts }: Variant ) => [
	...declarations,
	...parts.flatMap( ( part ) => part.declarations )
];

export type CaptureAsset = {
	name: string;
	kind: "font" | "image";
	type: string;
	size: number;
	source: string;
	data: string;
};

export type FetchedAsset = { url: string; type: string; size: number; data: string };

export type PageSvg = {
	name: string;
	markup: string;
	width: number;
	height: number;
	count: number;
};

export const assetPath = ( name: string ) => `assets/${name}`;

export type BackdropImage = {
	src: string;
	left: number;
	top: number;
	width: number;
	height: number;
};

export type ComponentCode = {
	css: string;
	html: string;
	react: string;
	tailwind: string;
	tailwindReact: string;
	theme: string;
	js: string;
};

export const handlerFrameworks = [ "DOM", "React", "Vue", "Svelte" ] as const;

export type HandlerFramework = typeof handlerFrameworks[number];

export type HandlerSource = {
	element: string;
	type: string;
	framework: HandlerFramework;
	source: string;
};

export type ComponentCapture = {
	image?: string;
	name: string;
	kind: string;
	className: string;
	html: string;
	rules: StyleRule[];
	statesWithStyles: ComponentState[];
	equalStates?: Partial<Record<ComponentState, ComponentState[]>>;
	disabledSelector: string;
	usesDisabledAttribute: boolean;
	browserFocusRing: boolean;
	rootCss: string;
	rootVariables: string[];
	scopedCss: string[];
	backdrop: string;
	anatomy: Anatomy;
	variants: Variant[];
	tokensUsed: string[];
	code: ComponentCode;
	size: { width: number; height: number };
	rootShift: { x: number; y: number };
	frame?: { width: number | null; height: number | null };
	hugsContent?: boolean;
	backdropImage?: BackdropImage;
	assets?: CaptureAsset[];
	sourceUrl: string;
	sourceTitle: string;
	handlers: HandlerSource[];
	animations: CaptureAnimation[];
	unoptimized?: CaptureVersion;
	isFinishing?: boolean;
	isRecordingInteraction?: boolean;
	motion?: {
		duration: number;
		loops: boolean;
		sources: MotionSource[];
		hasKeyframes: boolean;
		hasPointerScript: boolean;
	};
};

export type CaptureVersion = Pick<
	ComponentCapture,
	| "html"
	| "rules"
	| "statesWithStyles"
	| "equalStates"
	| "rootCss"
	| "rootVariables"
	| "scopedCss"
	| "anatomy"
	| "variants"
	| "animations"
	| "code"
>;

export const captureVersionOf = (
	capture: ComponentCapture,
	optimized: boolean
): ComponentCapture =>
	optimized || !capture.unoptimized ? capture : { ...capture, ...capture.unoptimized };

export const previewPadding = 24;

export const stateCaptionOf = ( capture: ComponentCapture, state: ComponentState ) =>
	[ state, ...capture.equalStates?.[state] ?? [] ].map( ( shown ) => stateLabels[shown] ).join(
		" - "
	);

const declaredPropertyOf = ( declaration: string ) =>
	declaration.slice( 0, declaration.indexOf( ":" ) ).trim();

export const effectiveStateOf = ( rules: StyleRule[], state: ComponentState ) => {
	const byPart = new Map<string, Map<string, string>>();
	for ( const layer of layeredStatesOf( state ) ) {
		for ( const { state: ruleState, className, pseudoElement, declarations } of rules ) {
			if ( ruleState !== layer || declarations.length === 0 ) continue;
			const key = `${className}${pseudoElement}`;
			const part = byPart.get( key ) ?? new Map<string, string>();
			declarations.forEach( ( declaration ) =>
				part.set( declaredPropertyOf( declaration ), declaration )
			);
			byPart.set( key, part );
		}
	}
	return [ ...byPart ]
		.map( ( [ key, part ] ) => [ key, [ ...part.values() ].sort() ] as const )
		.sort( ( [ first ], [ second ] ) => first.localeCompare( second ) );
};

export const statesByStyle = (
	rules: StyleRule[],
	{ browserFocusRing }: { browserFocusRing: boolean }
) => {
	const effectiveOf = ( state: ComponentState ) => effectiveStateOf( rules, state );
	const signatureOf = ( state: ComponentState ) => JSON.stringify( effectiveOf( state ) );
	const shown: ComponentState[] = [ "default" ];
	const equalStates: Partial<Record<ComponentState, ComponentState[]>> = {};
	const hasStyles = ( state: ComponentState ) =>
		effectiveOf( state ).length > 0
		|| ( state === "focus" && browserFocusRing );
	for ( const state of componentStates ) {
		if ( state === "default" || !hasStyles( state ) ) continue;
		const twin = shown.find( ( candidate ) =>
			candidate !== "default" && signatureOf( candidate ) === signatureOf( state )
		);
		if ( twin ) equalStates[twin] = [ ...equalStates[twin] ?? [], state ];
		else shown.push( state );
	}
	return { statesWithStyles: shown, equalStates };
};

const stateMarker = "data-state";

const realStateSelectors = ( disabledSelector: string ): Record<ComponentState, string> => ( {
	default: "",
	hover: ":hover",
	focus: ":focus-visible",
	pressed: ":active",
	disabled: disabledSelector
} );

const forcedStateSelector = ( state: ComponentState ) =>
	state === "default" ? "" : `[${stateMarker}~="${state}"]`;

const block = ( selector: string, declarations: string[] ) =>
	`${selector} {\n${declarations.map( ( declaration ) => `\t${declaration}` ).join( "\n" )}\n}`;

const selectorOf = (
	{ className, pseudoElement, state, selfState = "" }: StyleRule,
	rootClass: string,
	stateSelector: string
) => {
	if ( state === "default" ) return `.${className}${selfState}${pseudoElement}`;
	return className === rootClass
		? `.${rootClass}${stateSelector}${selfState}${pseudoElement}`
		: `.${rootClass}${stateSelector} .${className}${selfState}${pseudoElement}`;
};

const rulesCss = ( capture: ComponentCapture, selectorFor: ( state: ComponentState ) => string ) =>
	nestedRulesCss( capture, {
		selectorFor,
		rootVariables: capture.rootVariables,
		scopedCss: capture.scopedCss
	} );

export const cleanSelectorOf = ( capture: ComponentCapture, rule: StyleRule ) =>
	selectorOf(
		rule,
		capture.className,
		realStateSelectors( capture.disabledSelector )[rule.state]
	);

export const cleanCssOf = ( capture: ComponentCapture ) =>
	rulesCss( capture, ( state ) => realStateSelectors( capture.disabledSelector )[state] );

const imageLayerOf = ( backdropImage: BackdropImage, x: string, y: string ) =>
	`url("${backdropImage.src}") ${x} ${y} / ${backdropImage.width}px ${backdropImage.height}px no-repeat`;

type TileScope = { page: string; body: string; surround: "fixed" | "absolute" };

const documentScope: TileScope = { page: "html", body: "body", surround: "fixed" };

const blurredSurroundCss = ( backdropImage: BackdropImage | undefined, scope: TileScope ) =>
	backdropImage
		? `${scope.body}::before { content: ""; position: ${scope.surround}; inset: -64px; z-index: -1; background: url("${backdropImage.src}") center / cover; filter: blur(32px); }`
		: "";

const backdropCssOf = (
	{ backdrop, backdropImage }: ComponentCapture,
	position: ( image: BackdropImage ) => [ string, string ],
	scope = documentScope
) => `${scope.page} { background: ${backdrop}; } ${scope.body} { background: ${
	backdropImage ? imageLayerOf( backdropImage, ...position( backdropImage ) ) : "none"
}; } ${blurredSurroundCss( backdropImage, scope )}`;

const tileInsetOf = ( capture: ComponentCapture ) =>
	`max(${previewPadding}px, round(down, (100vw - ${
		Math.ceil( capture.size.width )
	}px) / 2, 4px))`;

const tileBackdropCss = ( capture: ComponentCapture, inset: string, scope = documentScope ) =>
	backdropCssOf(
		capture,
		( image ) => [ `calc(${inset} - ${image.left}px)`, `${previewPadding - image.top}px` ],
		scope
	);

const rootResetCssOf = ( body: string ) => `:where(${body} > :first-child) { margin: 0; }`;

const rootResetCss = rootResetCssOf( "body" );

const focusRingCss = ( capture: ComponentCapture ) =>
	capture.browserFocusRing
		? `\n.${capture.className}${
			forcedStateSelector( "focus" )
		} { outline: -webkit-focus-ring-color auto 1px; }`
		: "";

const previewCssOf = ( capture: ComponentCapture ) =>
	`${rulesCss( capture, forcedStateSelector )}${focusRingCss( capture )}`;

const frameCssOf = ( { frame, hugsContent }: ComponentCapture, body = "body" ) => {
	const declarations = [
		...( frame?.width && !hugsContent ? [ `width: ${frame.width}px;` ] : [] ),
		...( frame?.height ? [ `height: ${frame.height}px;` ] : [] )
	];
	return declarations.length > 0
		? `\n${block( `${body} > [${stateMarker}]`, declarations )}`
		: "";
};

const escapeText = ( text: string ) =>
	text.replaceAll( "&", "&amp;" ).replaceAll( "<", "&lt;" ).replaceAll( ">", "&gt;" );

const redline = ( x1: number, y1: number, x2: number, y2: number, color: string ) =>
	`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="1"/>`;

const label = ( x: number, y: number, text: string, color: string, anchor = "middle" ) =>
	`<text x="${x}" y="${y}" fill="${color}" font-size="10" font-family="ui-monospace, monospace" text-anchor="${anchor}">${
		escapeText( text )
	}</text>`;

const round = ( value: number ) => Math.round( value * 10 ) / 10;

const anatomySvg = ( { width, height, padding, gap, radius, parts }: Anatomy, inset: string ) => {
	const origin = previewPadding;
	const red = "#f24822";
	const green = "#2f9e44";
	const purple = "#9b5de5";
	const right = origin + width;
	const bottom = origin + height;
	const shapes = [
		`<rect x="${origin}" y="${origin}" width="${width}" height="${height}" fill="none" stroke="${red}" stroke-dasharray="3 2"/>`,
		redline( origin, bottom + 8, right, bottom + 8, red ),
		label( origin + width / 2, bottom + 20, `${round( width )} × ${round( height )}`, red ),
		...( padding.left > 0
			? [
				`<rect x="${origin}" y="${origin}" width="${padding.left}" height="${height}" fill="${green}" fill-opacity="0.18" clip-path="url(#st-shape)"/>`,
				label(
					origin + padding.left / 2,
					origin - 6,
					String( round( padding.left ) ),
					green
				)
			]
			: [] ),
		...( padding.top > 0
			? [
				`<rect x="${origin}" y="${origin}" width="${width}" height="${padding.top}" fill="${green}" fill-opacity="0.18" clip-path="url(#st-shape)"/>`,
				label(
					right + 12,
					origin + padding.top / 2 + 3,
					String( round( padding.top ) ),
					green
				)
			]
			: [] ),
		...( radius > 0 ? [ label( right, origin - 6, `r ${round( radius )}`, red, "end" ) ] : [] ),
		...parts.map( ( part ) =>
			`<rect x="${origin + part.left}" y="${
				origin + part.top
			}" width="${part.width}" height="${part.height}" fill="none" stroke="${purple}" stroke-opacity="0.8"/>`
		),
		...( gap !== null && gap > 0
			? [ label( origin + width / 2, origin - 6, `gap ${round( gap )}`, purple ) ]
			: [] )
	];
	return `<svg class="st-anatomy" width="${right + 40}" height="${
		bottom + 28
	}" style="position:absolute;left:calc(${inset} - ${origin}px);top:0;overflow:visible;pointer-events:none"><defs><clipPath id="st-shape"><rect x="${origin}" y="${origin}" width="${width}" height="${height}" rx="${
		Math.min( radius, width / 2, height / 2 )
	}"/></clipPath></defs>${shapes.join( "" )}</svg>`;
};

const withRootAttributes = ( html: string, attributes: string ) =>
	html.replace( /^<([a-z][\w-]*)/i, `<$1 ${attributes}` );

const variantHtml = ( capture: ComponentCapture, variant: Variant | null ) =>
	variant
		? capture
			.html
			.replace(
				`class="${capture.className}"`,
				`class="${capture.className} ${variant.modifier}"`
			)
			.replace( `>${escapeText( capture.name )}<`, `>${escapeText( variant.text )}<` )
		: capture.html;

const withEmbeddedAssets = ( { assets = [] }: ComponentCapture, text: string ) =>
	assets.reduce(
		( resolved, asset ) => resolved.replaceAll( assetPath( asset.name ), asset.data ),
		text
	);

const stateHtmlOf = ( capture: ComponentCapture, state: ComponentState, variant: Variant | null ) =>
	withRootAttributes(
		variantHtml( capture, variant ),
		`${stateMarker}="${layeredStatesOf( state ).join( " " )}"${
			state === "disabled" && capture.usesDisabledAttribute ? " disabled" : ""
		}`
	);

const tileCssOf = (
	capture: ComponentCapture,
	inset: string,
	scope: TileScope,
	backdrop: string
) => `${scope.page}, ${scope.body} { margin: 0; overflow: hidden; } ${scope.body} { position: relative; display: flex; align-items: flex-start; box-sizing: border-box; width: max-content; min-width: 100%; padding: ${previewPadding}px; padding-left: ${inset}; } ${backdrop} ${
	rootResetCssOf( scope.body )
} ${scope.body} > :first-child { flex: none; ${rootSizingCss( capture )} }`;

export const previewDocumentOf = (
	capture: ComponentCapture,
	state: ComponentState,
	{ variant = null, showAnatomy = false }: { variant?: Variant | null; showAnatomy?: boolean } =
		{}
) => {
	const inset = tileInsetOf( capture );
	return withEmbeddedAssets(
		capture,
		`<!doctype html><meta charset="utf-8"><base target="_blank"><style>${
			tileCssOf( capture, inset, documentScope, tileBackdropCss( capture, inset ) )
		}</style><style>${previewCssOf( capture )}${frameCssOf( capture )}</style>${
			stateHtmlOf( capture, state, variant )
		}${showAnatomy ? anatomySvg( capture.anatomy, inset ) : ""}`
	);
};

export const stillTileClasses = { page: "st-page", body: "st-body" } as const;

export type StillTile = { css: string[]; html: string; width: number; height: number };

const stillScope: TileScope = {
	page: `.${stillTileClasses.page}`,
	body: `.${stillTileClasses.body}`,
	surround: "absolute"
};

export const stillTileOf = (
	capture: ComponentCapture,
	state: ComponentState,
	{ withBackdrop }: { withBackdrop: boolean }
): StillTile => {
	const inset = `${previewPadding}px`;
	const width = Math.ceil( capture.size.width ) + previewPadding * 2;
	const height = Math.ceil( capture.size.height ) + previewPadding * 2;
	const backdrop = withBackdrop ? tileBackdropCss( capture, inset, stillScope ) : "";
	const pageSize =
		`${stillScope.page} { position: relative; width: ${width}px; height: ${height}px; }`;
	return {
		css: [
			withEmbeddedAssets(
				capture,
				`${pageSize} ${tileCssOf( capture, inset, stillScope, backdrop )}`
			),
			withEmbeddedAssets(
				capture,
				`${previewCssOf( capture )}${frameCssOf( capture, `:where(${stillScope.body})` )}`
			)
		],
		html: withEmbeddedAssets( capture, stateHtmlOf( capture, state, null ) ),
		width,
		height
	};
};

export const livePadding = 48;
const roundingSlack = 1;

export const liveWidthOf = ( capture: ComponentCapture ) =>
	Math.ceil( capture.size.width ) + roundingSlack + livePadding * 2;

const liveBackdropCss = ( capture: ComponentCapture ) =>
	backdropCssOf( capture, ( image ) => [
		`calc(50% + ${image.width / 2 - ( image.left + capture.size.width / 2 )}px)`,
		`calc(50% + ${image.height / 2 - ( image.top + capture.size.height / 2 )}px)`
	] );

const rootDeclarationOf = ( capture: ComponentCapture, property: string ) =>
	capture
		.rules
		.find( ( rule ) => isBaseRule( rule ) && rule.className === capture.className )
		?.declarations
		.find( ( declaration ) => declaration.startsWith( `${property}:` ) );

const isInlineRoot = ( capture: ComponentCapture ) => {
	const display = rootDeclarationOf( capture, "display" );
	return display === undefined || /^display:\s*inline/.test( display );
};

const rootWidthCss = ( capture: ComponentCapture ) => {
	if ( rootDeclarationOf( capture, "width" ) ) return "";
	if ( isInlineRoot( capture ) || capture.hugsContent ) return "width: max-content;";
	if ( capture.frame?.width ) return "";
	return `box-sizing: border-box; width: ${capture.size.width}px;`;
};

const rootShiftCss = ( { rootShift: { x, y } }: ComponentCapture ) =>
	x === 0 && y === 0 ? "" : ` margin: ${-y}px ${x}px ${y}px ${-x}px;`;

const rootSizingCss = ( capture: ComponentCapture ) =>
	`${rootWidthCss( capture )}${rootShiftCss( capture )}`;

export type LiveOptions = { solidColor?: string | null; colors?: ReadonlyMap<string, string> };

const escapePattern = ( text: string ) => text.replace( /[.*+?^${}()|[\]\\]/g, "\\$&" );

const withColors = ( css: string, colors: ReadonlyMap<string, string>, rootClass: string ) => {
	let result = css;
	const variables: string[] = [];
	for ( const [ from, to ] of colors ) {
		if ( from.startsWith( "--" ) ) variables.push( `${from}: ${to} !important;` );
		else {
			result = result.replace(
				new RegExp( `(?<![\\w#-])${escapePattern( from )}(?![\\w-])`, "g" ),
				to
			);
		}
	}
	return variables.length > 0
		? `${result}\n${block( `:root,\n.${rootClass}`, variables )}`
		: result;
};

const solidBackdropCss = ( color: string ) =>
	`html { background: ${color}; } body { background: none; }`;

export const liveStyleId = "st-live-css";

export const liveCssOf = ( capture: ComponentCapture, colors: ReadonlyMap<string, string> ) =>
	withEmbeddedAssets(
		capture,
		`${withColors( cleanCssOf( capture ), colors, capture.className )}${
			frameCssOf( capture ).replace( `body > [${stateMarker}]`, "body > :first-child" )
		}`
	);

export const liveDocumentOf = ( capture: ComponentCapture, options: LiveOptions = {} ) =>
	withEmbeddedAssets(
		capture,
		`<!doctype html><meta charset="utf-8"><base target="_blank"><style>html { height: 100%; } body { display: grid; place-items: center; box-sizing: border-box; min-height: 100%; margin: 0; padding: ${livePadding}px; } ${rootResetCss} body > :first-child { ${
			rootSizingCss( capture )
		} } ${
			options.solidColor ? solidBackdropCss( options.solidColor ) : liveBackdropCss( capture )
		}</style><style id="${liveStyleId}">${
			liveCssOf( capture, options.colors ?? new Map() )
		}</style>${capture.html}`
	);

const closingScript = /<\/script/gi;

export const inlineScriptOf = ( script: string ) => script.replace( closingScript, "<\\/script" );

export const oneFileOf = ( capture: ComponentCapture ) =>
	withEmbeddedAssets(
		capture,
		[
			"<!doctype html>",
			"<meta charset=\"utf-8\">",
			`<style>\n${capture.code.css}\n</style>`,
			capture.code.html,
			...( capture.code.js
				? [ `<script>\n${inlineScriptOf( capture.code.js )}\n</script>` ]
				: [] )
		]
			.join( "\n" ) + "\n"
	);

const withContentHeight = ( capture: ComponentCapture ): ComponentCapture =>
	capture.frame ? { ...capture, frame: { ...capture.frame, height: null } } : capture;

export const interactiveDocumentOf = (
	capture: ComponentCapture,
	options: LiveOptions = {}
): InteractivePreview => ( {
	kind: "render",
	document: liveDocumentOf( withContentHeight( capture ), options ),
	script: capture.code.js
} );

export const hasScript = ( capture: ComponentCapture ) => capture.code.js !== "";
