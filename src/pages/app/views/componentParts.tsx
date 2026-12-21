import { For, Show, createEffect, createMemo, createSignal, on, onCleanup, onMount } from "solid-js";
import type { LintFinding, LintProblem } from "../../../core/capture/css/cssLint";
import { lintCapture } from "../../../core/capture/css/cssLint";
import type { CaptureAnimation } from "../../../shared/capture/captureAnimations";
import { animationTitleOf } from "../../../shared/capture/captureAnimations";
import type { CaptureAsset, ComponentCapture, ComponentState, HandlerSource, PageSvg, Variant } from "../../../shared/capture/components";
import { captureVersionOf, componentStates, hasScript, interactiveDocumentOf, livePadding, liveWidthOf, previewDocumentOf, previewPadding, stateCaptionOf, stateLabels } from "../../../shared/capture/components";
import type { InteractivePreview } from "../../../shared/capture/interactivePreview";
import { interactivePreviewPage } from "../../../shared/capture/interactivePreview";
import type { MotionSource, SourceFrame } from "../../../shared/motion/motionSources";
import type { PreferenceStore } from "../preferences";
import { WindowOutline } from "../ui/chrome";
import { ScrollLinesCheck } from "../ui/codeLines";
import { Check } from "../ui/controls";
import { EasingCurve } from "../ui/easingCurve";
import { Field, Group } from "../ui/fields";
import type { ScriptTokenKind } from "../ui/scriptSyntax";
import { scriptTokens } from "../ui/scriptSyntax";
import { CssCode, MarkupCode } from "../ui/syntax";

const problemLabels: Record<LintProblem, string> = {
	invalid: "Invalid",
	overridden: "Overridden",
	redundant: "Redundant"
};
const anatomyRoom = 36;

export const [ optimized, setOptimized ] = createSignal( true );

const sizeText = ( bytes: number ) =>
	bytes < 1024 ? `${bytes} B` : `${Math.round( bytes / 102.4 ) / 10} KB`;

export const AssetRow = ( props: { asset: CaptureAsset } ) => (
	<Field
		label={ props.asset.name }
		hint={ props.asset.source }
	>
		{ `${props.asset.kind} - ${sizeText( props.asset.size )} ` }
		<a class="miniButton" href={ props.asset.data } download={ props.asset.name }>
			Save
		</a>
	</Field>
);

export const Preview = (
	props: {
		capture: ComponentCapture;
		state: ComponentState;
		variant?: Variant;
		showAnatomy?: boolean;
		title: string;
	}
) => (
	<iframe
		class="componentPreview"
		sandbox=""
		title={ props.title }
		data-state={ props.state }
		style={ {
			height: `${
				props.capture.size.height
				+ previewPadding * 2
				+ ( props.showAnatomy ? anatomyRoom : 0 )
			}px`
		} }
		srcdoc={ previewDocumentOf( props.capture, props.state, {
			variant: props.variant ?? null,
			showAnatomy: props.showAnatomy ?? false
		} ) }
	/>
);

export const StateTile = ( props: { capture: ComponentCapture; state: ComponentState } ) => (
	<figure class="stateTile">
		<Preview
			capture={ props.capture }
			state={ props.state }
			title={ `${stateCaptionOf( props.capture, props.state )} state` }
		/>
		<figcaption>
			{ stateCaptionOf( props.capture, props.state ) }
		</figcaption>
	</figure>
);

export const VariantTile = ( props: { capture: ComponentCapture; variant: Variant } ) => (
	<figure class="stateTile">
		<Preview
			capture={ props.capture }
			state="default"
			variant={ props.variant }
			title={ `${props.variant.name} variant` }
		/>
		<figcaption>
			<span>
				{ props.variant.name }
			</span>{" "}
			<span class="count">
				{ props.variant.count } on this page
			</span>
		</figcaption>
	</figure>
);

const CopyButton = ( props: { text: string; label: string } ) => {
	const [ copied, setCopied ] = createSignal( false );
	const copy = async () => {
		await navigator.clipboard.writeText( props.text );
		setCopied( true );
		setTimeout( () => setCopied( false ), 900 );
	};
	return (
		<button
			class="textButton"
			aria-label={ `Copy ${props.label}` }
			onClick={ () => void copy() }
		>
			{ copied() ? "Copied" : "Copy" }
		</button>
	);
};

const scriptClasses: Record<ScriptTokenKind, string> = {
	comment: "syntaxComment",
	string: "syntaxString",
	number: "syntaxNumber",
	keyword: "syntaxKeyword",
	function: "syntaxFunction",
	property: "syntaxProperty",
	punctuation: "syntaxPunctuation"
};

type ScriptPiece = { text: string; kind: ScriptTokenKind | null };

const scriptPiecesOf = ( code: string ) => {
	const pieces: ScriptPiece[] = [];
	let last = 0;
	for ( const { kind, start, end } of scriptTokens( code ) ) {
		if ( start > last ) pieces.push( { text: code.slice( last, start ), kind: null } );
		pieces.push( { text: code.slice( start, end ), kind } );
		last = end;
	}
	if ( last < code.length ) pieces.push( { text: code.slice( last ), kind: null } );
	return pieces;
};

export const ScriptCode = ( props: { code: string; label?: string } ) => {
	const pieces = createMemo( () => scriptPiecesOf( props.code ) );
	return (
		<pre class="code" aria-label={ props.label }>
			<For each={ pieces() }>
				{ ( piece ) =>
					piece.kind
						? (
							<span class={ scriptClasses[piece.kind] }>
								{ piece.text }
							</span>
						)
						: piece.text }
			</For>
		</pre>
	);
};

type CodeLanguage = "css" | "markup" | "script";

const CodeView = ( props: { code: string; language: CodeLanguage; label: string } ) => {
	if ( props.language === "css" ) return <CssCode css={ props.code } label={ props.label } />;
	if ( props.language === "script" ) {
		return <ScriptCode code={ props.code } label={ props.label } />;
	}
	return <MarkupCode markup={ props.code } label={ props.label } />;
};

const CodePart = ( props: { title: string; code: string; language: CodeLanguage } ) => (
	<div class="codePart">
		<div class="codePartHeader">
			<h4 class="codePartTitle">
				{ props.title }
			</h4>
			<CopyButton text={ props.code } label={ props.title } />
		</div>
		<CodeView code={ props.code } language={ props.language } label={ `${props.title} code` } />
	</div>
);

const LintRow = ( props: { finding: LintFinding } ) => (
	<li data-problem={ props.finding.problem }>
		<span class="lintProblem">
			{ problemLabels[props.finding.problem] }
		</span>
		<code class="selector">
			{ props.finding.selector }
		</code>
		<span>
			<code>
				{ props.finding.declaration }
			</code>
			{ ` ${props.finding.detail}` }
			<Show when={ props.finding.by }>
				{ ( by ) => (
					<code class="lintBy">
						{ by() }
					</code>
				) }
			</Show>
		</span>
	</li>
);

const LintNotes = ( props: { findings: LintFinding[] } ) => (
	<Show when={ props.findings.length > 0 }>
		<div class="codePart" aria-label="Lint">
			<h4 class="codePartTitle">
				{ `Lint ${props.findings.length}` }
			</h4>
			<ul class="lintList">
				<For
					each={ props
						.findings }
				>
					{ ( finding ) => <LintRow finding={ finding } /> }
				</For>
			</ul>
		</div>
	</Show>
);

export const CodeWindow = ( props: { capture: ComponentCapture; store?: PreferenceStore } ) => {
	const [ isReact, setReact ] = createSignal( false );
	const [ isTailwind, setTailwind ] = createSignal( false );
	const code = () => props.capture.code;
	const markup = () => {
		if ( isTailwind() ) return isReact() ? code().tailwindReact : code().tailwind;
		return isReact() ? code().react : code().html;
	};
	const css = () => isTailwind() ? code().theme : code().css;
	const findings = createMemo( () => lintCapture( props.capture ) );
	return (
		<section class="group" aria-label="Code">
			<div class="groupHeader">
				<h3 class="groupTitle">
					Code
				</h3>
				<div class="row">
					<Show when={ props.store }>
						{ ( store ) => <ScrollLinesCheck store={ store() } /> }
					</Show>
					<Show when={ props.capture.unoptimized }>
						<Check label="Optimize" checked={ optimized() } onChange={ setOptimized } />
					</Show>
					<button
						class="miniButton"
						aria-pressed={ isReact() }
						onClick={ () => setReact( !isReact() ) }
					>
						React
					</button>
					<button
						class="miniButton"
						aria-pressed={ isTailwind() }
						onClick={ () => setTailwind( !isTailwind() ) }
					>
						Tailwind
					</button>
				</div>
			</div>
			<CodePart title={ isReact() ? "JSX" : "HTML" } code={ markup() } language="markup" />
			<Show when={ css() }>
				<CodePart
					title={ isTailwind() ? "Theme CSS" : "CSS" }
					code={ css() }
					language="css"
				/>
			</Show>
			<Show when={ code().js }>
				<CodePart title="JS" code={ code().js } language="script" />
			</Show>
			<LintNotes findings={ findings() } />
			<WindowOutline />
		</section>
	);
};

const AnimationPart = ( props: { animation: CaptureAnimation } ) => (
	<div class="codePart">
		<div class="codePartHeader">
			<h4 class="codePartTitle">
				{ animationTitleOf( props.animation ) }
			</h4>
			<CopyButton
				text={ props.animation.keyframes }
				label={ `${props.animation.name} keyframes` }
			/>
		</div>
		<div class="row">
			<EasingCurve samples={ props.animation.easingSamples } />
			<code class="selector" title={ props.animation.easing }>
				{ props.animation.easing }
			</code>
		</div>
		<CssCode css={ props.animation.keyframes } label={ `${props.animation.name} keyframes` } />
	</div>
);

export const AnimationsWindow = ( props: { animations: CaptureAnimation[] } ) => (
	<Show when={ props.animations.length > 0 }>
		<section class="group" aria-label="Animations">
			<h3 class="groupTitle">
				Animations
			</h3>
			<For
				each={ props
					.animations }
			>
				{ ( animation ) => <AnimationPart animation={ animation } /> }
			</For>
			<WindowOutline />
		</section>
	</Show>
);

const svgDataUrlOf = ( markup: string ) =>
	`data:image/svg+xml;charset=utf-8,${encodeURIComponent( markup )}`;

const SvgTile = ( props: { svg: PageSvg } ) => (
	<figure class="stateTile svgTile">
		<img
			class="svgPreview"
			src={ svgDataUrlOf( props.svg.markup ) }
			alt={ props.svg.name }
			width={ props.svg.width }
			height={ props.svg.height }
		/>
		<figcaption>
			<span title={ props.svg.name }>
				{ props.svg.name }
			</span>
			<Show when={ props.svg.count > 1 }>
				<span class="count">
					{ props.svg.count } on this page
				</span>
			</Show>
			<CopyButton text={ props.svg.markup } label={ `${props.svg.name} SVG` } />
			<a
				class="textButton"
				href={ svgDataUrlOf( props.svg.markup ) }
				download={ `${props.svg.name}.svg` }
			>
				Save
			</a>
		</figcaption>
	</figure>
);

export const SvgsWindow = ( props: { svgs: PageSvg[] } ) => (
	<Show when={ props.svgs.length > 0 }>
		<section class="group" aria-label="SVGs">
			<h3 class="groupTitle">
				SVGs
			</h3>
			<div class="svgGrid">
				<For each={ props.svgs }>
					{ ( svg ) => <SvgTile svg={ svg } /> }
				</For>
			</div>
			<WindowOutline />
		</section>
	</Show>
);

const fileName = ( path: string ) => path.split( /[/?#]/ ).filter( Boolean ).at( -1 ) ?? path;

const frameText = ( frame: SourceFrame ) => {
	const place = frame.original
		? `${fileName( frame.original.source )}:${frame.original.line}`
		: `${fileName( frame.url )}:${frame.line}:${frame.column}`;
	return `${frame.functionName || "anonymous"} - ${place}`;
};

const SourcePart = ( props: { source: MotionSource } ) => (
	<div class="codePart">
		<div class="codePartHeader">
			<h4 class="codePartTitle">
				{ `${props.source.kinds.slice( 0, 3 ).join( ", " )} - ${props.source.count} calls` }
			</h4>
		</div>
		<ol class="sourceFrames">
			<For each={ props.source.frames }>
				{ ( frame ) => (
					<li>
						{ frameText( frame ) }
					</li>
				) }
			</For>
		</ol>
		<Show when={ props.source.snippet }>
			{ ( snippet ) => (
				<pre
					class="code"
					aria-label={ `${fileName( snippet().file )} source` }
				>
					{ snippet().text }
				</pre>
			) }
		</Show>
	</div>
);

const MotionSourceWindow = ( props: { sources: MotionSource[] } ) => (
	<Show when={ props.sources.length > 0 }>
		<section class="group" aria-label="Motion source">
			<h3 class="groupTitle">
				Motion source
			</h3>
			<For
				each={ props
					.sources }
			>
				{ ( source ) => <SourcePart source={ source } /> }
			</For>
			<WindowOutline />
		</section>
	</Show>
);

const HandlerPart = ( props: { handler: HandlerSource } ) => (
	<div class="codePart">
		<div class="codePartHeader">
			<h4 class="codePartTitle">
				{ `${props.handler.element} - ${props.handler.type} - ${props.handler.framework}` }
			</h4>
		</div>
		<ScriptCode code={ props.handler.source } label={ `${props.handler.type} handler` } />
	</div>
);

const HandlersWindow = ( props: { handlers: HandlerSource[] } ) => (
	<Show when={ props.handlers.length > 0 }>
		<section class="group" aria-label="Handlers">
			<h3 class="groupTitle">
				Handlers
			</h3>
			<For
				each={ props
					.handlers }
			>
				{ ( handler ) => <HandlerPart handler={ handler } /> }
			</For>
			<WindowOutline />
		</section>
	</Show>
);

export const InteractiveFrame = (
	props: {
		preview: InteractivePreview;
		title: string;
		class: string;
		ref?: ( frame: HTMLIFrameElement ) => void;
	}
) => {
	const source = chrome.runtime.getURL( interactivePreviewPage );
	let frame: HTMLIFrameElement | undefined;
	const post = () => frame?.contentWindow?.postMessage( props.preview, "*" );
	createEffect( on( () => props.preview, () => {
		if ( frame ) frame.src = source;
	}, { defer: true } ) );
	return (
		<iframe
			ref={ ( element ) => {
				frame = element;
				props.ref?.( element );
			} }
			class={ props.class }
			sandbox="allow-scripts"
			src={ source }
			title={ props.title }
			onLoad={ post }
		/>
	);
};

const ScriptedLiveWindow = ( props: { capture: ComponentCapture } ) => {
	const preview = createMemo( () => interactiveDocumentOf( props.capture ) );
	let stage: HTMLDivElement | undefined;
	let frame: HTMLIFrameElement | undefined;
	const fit = () => {
		if ( !stage || !frame || stage.clientWidth === 0 ) return;
		const scale = Math.min( 1, stage.clientWidth / liveWidthOf( props.capture ) );
		frame.style.width = `${stage.clientWidth / scale}px`;
		frame.style.height = `${stage.clientHeight / scale}px`;
		frame.style.transform = scale < 1 ? `scale(${scale})` : "";
	};
	onMount( () => {
		const observer = new ResizeObserver( fit );
		if ( stage ) observer.observe( stage );
		onCleanup( () => observer.disconnect() );
	} );
	return (
		<section class="group" aria-label="Live">
			<h3 class="groupTitle">
				Live
			</h3>
			<div
				ref={ stage }
				class="scriptedStage"
				style={ { height: `${props.capture.size.height + livePadding * 2}px` } }
			>
				<InteractiveFrame
					preview={ preview() }
					title={ `${props.capture.name}, live` }
					class="scriptedFrame"
					ref={ ( element ) => {
						frame = element;
						fit();
					} }
				/>
			</div>
			<WindowOutline />
		</section>
	);
};

export const ComponentWindows = (
	props: { capture: ComponentCapture; store?: PreferenceStore; showsLive?: boolean }
) => {
	const shown = createMemo( () => captureVersionOf( props.capture, optimized() ) );
	const missing = () =>
		componentStates.filter( ( state ) =>
			!shown().statesWithStyles.includes( state )
			&& !Object.values( shown().equalStates ?? {} ).some( ( twins ) =>
				twins?.includes( state )
			)
		);
	return (
		<>
			<Show when={ props.showsLive && hasScript( shown() ) }>
				<ScriptedLiveWindow capture={ shown() } />
			</Show>
			<section class="group" aria-label="States">
				<h3 class="groupTitle">
					States
				</h3>
				<div class="stateGrid">
					<For each={ shown().statesWithStyles }>
						{ ( state ) => <StateTile capture={ shown() } state={ state } /> }
					</For>
				</div>
				<Show when={ missing().length > 0 }>
					<p class="muted small">
						No styles for{" "}
						{ missing().map( ( state ) => stateLabels[state] ).join( ", " ) }.
					</p>
				</Show>
				<WindowOutline />
			</section>
			<section class="group" aria-label="Anatomy">
				<h3 class="groupTitle">
					Anatomy
				</h3>
				<Preview
					capture={ shown() }
					state="default"
					showAnatomy
					title="Anatomy"
				/>
				<WindowOutline />
			</section>
			<Show when={ shown().variants.length > 0 }>
				<section class="group" aria-label="Variants">
					<h3 class="groupTitle">
						Variants
					</h3>
					<div class="stateGrid">
						<For each={ shown().variants }>
							{ ( variant ) => (
								<VariantTile
									capture={ shown() }
									variant={ variant }
								/>
							) }
						</For>
					</div>
					<WindowOutline />
				</section>
			</Show>
			<Show when={ shown().tokensUsed.length > 0 }>
				<section class="group" aria-label="Tokens used">
					<h3 class="groupTitle">
						Tokens used
					</h3>
					<span class="chips">
						<For each={ shown().tokensUsed }>
							{ ( name ) => (
								<span class="tokenChip">
									{ name }
								</span>
							) }
						</For>
					</span>
					<WindowOutline />
				</section>
			</Show>
			<Show when={ ( shown().assets ?? [] ).length > 0 }>
				<Group title="Assets">
					<For each={ shown().assets ?? [] }>
						{ ( asset ) => <AssetRow asset={ asset } /> }
					</For>
				</Group>
			</Show>
			<AnimationsWindow animations={ shown().animations } />
			<CodeWindow capture={ shown() } store={ props.store } />
			<MotionSourceWindow sources={ shown().motion?.sources ?? [] } />
			<HandlersWindow handlers={ shown().handlers } />
		</>
	);
};
