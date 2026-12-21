export type ScriptTiming = {
	source: string;
	name: string;
	invoker: string;
	duration: number;
	forcedLayout: number;
};

export type FunctionTime = {
	name: string;
	source: string;
	invoker: string;
	duration: number;
	forcedLayout: number;
	calls: number;
};

export type LongFrame = {
	start: number;
	duration: number;
	blocking: number;
	scripts: ScriptTiming[];
};

export type WasmModule = {
	bytes: number;
	compileMs: number;
	instantiateMs: number;
	imports: number;
	exports: number;
	memoryPages: number[];
};

export type ProfileData = {
	url: string;
	title: string;
	label: string;
	createdAt: number;
	session: {
		duration: number;
		layoutShift: number;
		shifts: { value: number; sources: string[] }[];
		resources: number;
		transferBytes: number;
	};
	javascript: {
		longFrames: LongFrame[];
		totalBlocking: number;
		interactionToNextPaint: number | null;
		interactionTarget: string;
		scriptTime: { source: string; duration: number }[];
		userTiming: { name: string; kind: string; start: number; duration: number }[];
	};
	wasm: WasmModule[];
	css: {
		sheets: number;
		unreadableSheets: number;
		rules: number;
		selectors: number;
		customProperties: number;
		layers: number;
		unusedRules: number;
		unusedBytes: number;
		unusedSample: string[];
		maxSpecificity: string;
		maxSpecificitySelector: string;
		averageSpecificity: number;
	};
	visuals: { filmstrip: { at: number; image: string }[]; final: string | null };
};

export type ProfileMeta = {
	id: string;
	url: string;
	title: string;
	label: string;
	createdAt: number;
	kind: "profile" | "rip";
};

type Metric = {
	label: string;
	read: ( profile: ProfileData ) => number | null;
	unit: "ms" | "" | "bytes";
};

export const metrics: Metric[] = [
	{ label: "Session", read: ( profile ) => profile.session.duration, unit: "ms" },
	{ label: "Layout shift", read: ( profile ) => profile.session.layoutShift, unit: "" },
	{
		label: "Long animation frames",
		read: ( profile ) => profile.javascript.longFrames.length,
		unit: ""
	},
	{ label: "Blocking time", read: ( profile ) => profile.javascript.totalBlocking, unit: "ms" },
	{
		label: "Interaction to next paint",
		read: ( profile ) => profile.javascript.interactionToNextPaint,
		unit: "ms"
	},
	{
		label: "Script time",
		read: ( profile ) =>
			profile.javascript.scriptTime.reduce( ( total, { duration } ) => total + duration, 0 ),
		unit: "ms"
	},
	{ label: "WebAssembly loaded", read: ( profile ) => profile.wasm.length, unit: "" },
	{
		label: "WebAssembly compile",
		read: ( profile ) =>
			profile.wasm.reduce( ( total, { compileMs } ) => total + compileMs, 0 ),
		unit: "ms"
	},
	{ label: "CSS rules", read: ( profile ) => profile.css.rules, unit: "" },
	{ label: "Unused CSS rules", read: ( profile ) => profile.css.unusedRules, unit: "" },
	{ label: "Unused CSS", read: ( profile ) => profile.css.unusedBytes, unit: "bytes" },
	{ label: "Requests", read: ( profile ) => profile.session.resources, unit: "" },
	{ label: "Transferred", read: ( profile ) => profile.session.transferBytes, unit: "bytes" }
];

export const formatMetric = ( value: number | null, unit: Metric["unit"] ) => {
	if ( value === null ) return "-";
	if ( unit === "ms" ) return `${Math.round( value )} ms`;
	if ( unit === "bytes" ) {
		return value >= 1024 * 1024
			? `${( value / 1024 / 1024 ).toFixed( 2 )} MB`
			: `${( value / 1024 ).toFixed( 1 )} KB`;
	}
	return Number.isInteger( value ) ? String( value ) : value.toFixed( 3 );
};

const listedFunctions = 20;

const functionKeyOf = ( { source, name, invoker }: ScriptTiming | FunctionTime ) =>
	JSON.stringify( [ source, name, invoker ] );

const scriptBuildHash = /[.-](?=[\w-]*\d)[\w-]{6,}(?=\.m?js$)/;

const buildlessUrlOf = ( url: string ) => {
	if ( !URL.canParse( url ) ) return url;
	const { origin, pathname } = new URL( url );
	return `${origin}${pathname.replace( scriptBuildHash, "" )}`;
};

const comparedFunctionKeyOf = ( { source, name, invoker }: FunctionTime ) =>
	JSON.stringify( [ buildlessUrlOf( source ), name, buildlessUrlOf( invoker ) ] );

export const functionNameOf = ( entry: FunctionTime ) => entry.name || "(anonymous)";

export const functionPlaceOf = ( entry: FunctionTime ) =>
	entry.source || entry.invoker || "(inline)";

export const shortPlaceOf = ( place: string ) => {
	if ( !URL.canParse( place ) ) return place;
	const { pathname, hostname } = new URL( place );
	return pathname.split( "/" ).filter( Boolean ).at( -1 ) ?? hostname;
};

const allFunctionTimes = ( profile: ProfileData ) => {
	const byFunction = new Map<string, FunctionTime>();
	for ( const script of profile.javascript.longFrames.flatMap( ( frame ) => frame.scripts ) ) {
		const key = functionKeyOf( script );
		const known = byFunction.get( key ) ?? {
			name: script.name,
			source: script.source,
			invoker: script.invoker,
			duration: 0,
			forcedLayout: 0,
			calls: 0
		};
		known.duration += script.duration;
		known.forcedLayout += script.forcedLayout;
		known.calls += 1;
		byFunction.set( key, known );
	}
	return [ ...byFunction.values() ].sort( ( first, second ) => second.duration - first.duration );
};

export const timePerFunction = ( profile: ProfileData ) =>
	allFunctionTimes( profile ).slice( 0, listedFunctions );

const deltaOf = ( first: number | null, second: number | null, unit: Metric["unit"] ) => {
	const delta = first === null || second === null ? null : second - first;
	return {
		before: formatMetric( first, unit ),
		after: formatMetric( second, unit ),
		delta: delta === null ? "-" : `${delta > 0 ? "+" : ""}${formatMetric( delta, unit )}`,
		isWorse: delta !== null && delta > 0,
		isBetter: delta !== null && delta < 0
	};
};

export const functionComparisonOf = ( before: ProfileData, after: ProfileData ) => {
	const earlier = new Map<string, FunctionTime>();
	for ( const entry of allFunctionTimes( before ) ) {
		const key = comparedFunctionKeyOf( entry );
		if ( !earlier.has( key ) ) earlier.set( key, entry );
	}
	return allFunctionTimes( after )
		.flatMap( ( entry ) => {
			const previous = earlier.get( comparedFunctionKeyOf( entry ) );
			return previous ? [ { previous, entry } ] : [];
		} )
		.slice( 0, listedFunctions )
		.map( ( { previous, entry } ) => ( {
			label: `${functionNameOf( entry )} in ${shortPlaceOf( functionPlaceOf( entry ) )}`,
			...deltaOf( previous.duration, entry.duration, "ms" )
		} ) );
};

export const comparisonOf = ( before: ProfileData, after: ProfileData ) =>
	metrics.map( ( { label, read, unit } ) => ( {
		label,
		...deltaOf( read( before ), read( after ), unit )
	} ) );

const escapeText = ( text: string ) =>
	text.replaceAll( "&", "&amp;" ).replaceAll( "<", "&lt;" ).replaceAll( ">", "&gt;" );

const table = ( headings: string[], rows: string[][] ) =>
	rows.length === 0
		? "<p class=\"muted\">None.</p>"
		: `<table><tr>${headings.map( ( heading ) => `<th>${heading}</th>` ).join( "" )}</tr>${
			rows
				.map( ( cells ) =>
					`<tr>${cells.map( ( cell ) => `<td>${cell}</td>` ).join( "" )}</tr>`
				)
				.join( "" )
		}</table>`;

export const reportCss = `
* { box-sizing: border-box; }
body { margin: 0; font: 14px/1.5 system-ui, sans-serif; color: #1b1f2a; background: #f6f7f9; }
header.top { padding: 32px 40px 20px; background: #fff; border-bottom: 1px solid #e3e5ea; }
header.top h1 { margin: 0; font-size: 22px; }
main { padding: 24px 40px 56px; display: flex; flex-direction: column; gap: 32px; }
h2 { margin: 0 0 12px; font-size: 17px; }
.muted { color: #5b6170; }
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 12px; }
.card { background: #fff; border: 1px solid #e3e5ea; border-radius: 8px; padding: 10px 14px; }
.card b { display: block; font-size: 20px; font-variant-numeric: tabular-nums; }
table { width: 100%; border-collapse: collapse; background: #fff; border: 1px solid #e3e5ea; }
th, td { padding: 6px 10px; text-align: left; border-bottom: 1px solid #eef0f3; vertical-align: top; overflow-wrap: anywhere; }
th { font-size: 12px; color: #5b6170; font-weight: 600; }
td { font-variant-numeric: tabular-nums; }
.worse { color: #b42318; }
.better { color: #067647; }
.strip { display: flex; gap: 8px; overflow-x: auto; }
.strip figure { margin: 0; }
.strip img { height: 120px; border: 1px solid #e3e5ea; border-radius: 4px; }
img.final { max-width: 100%; border: 1px solid #e3e5ea; border-radius: 6px; }
code { font: 12px ui-monospace, monospace; }
`;

export const profileReportOf = ( profile: ProfileData ) => {
	const cards = metrics
		.map( ( { label, read, unit } ) =>
			`<div class="card"><span class="muted">${label}</span><b>${
				formatMetric( read( profile ), unit )
			}</b></div>`
		)
		.join( "" );
	const frames = table(
		[ "Start", "Duration", "Blocking", "Scripts" ],
		profile.javascript.longFrames.map( ( frame ) => [
			`${Math.round( frame.start )} ms`,
			`${Math.round( frame.duration )} ms`,
			`${Math.round( frame.blocking )} ms`,
			frame
				.scripts
				.map( ( script ) =>
					`<code>${escapeText( script.name || "(anonymous)" )}</code> in ${
						escapeText( script.source || script.invoker )
					} - ${Math.round( script.duration )} ms`
				)
				.join( "<br>" )
		] )
	);
	const functions = timePerFunction( profile );
	const functionTimes = table(
		[ "Function", "Where", "Time", "Forced style and layout", "Runs" ],
		functions.map( ( entry ) => [
			`<code>${escapeText( functionNameOf( entry ) )}</code>`,
			escapeText( functionPlaceOf( entry ) ),
			`${Math.round( entry.duration )} ms`,
			`${Math.round( entry.forcedLayout )} ms`,
			String( entry.calls )
		] )
	);
	const scriptTime = table(
		[ "File", "Time in long frames" ],
		profile.javascript.scriptTime.map( ( { source, duration } ) => [
			escapeText( source ),
			`${Math.round( duration )} ms`
		] )
	);
	const wasm = table(
		[ "Size", "Compile", "Instantiate", "Imports", "Exports", "Memory (pages)" ],
		profile.wasm.map( ( module ) => [
			formatMetric( module.bytes, "bytes" ),
			`${module.compileMs.toFixed( 1 )} ms`,
			`${module.instantiateMs.toFixed( 1 )} ms`,
			String( module.imports ),
			String( module.exports ),
			module.memoryPages.join( " → " ) || "-"
		] )
	);
	const css = profile.css;
	const shifts = table(
		[ "Layout shift", "Moved" ],
		profile.session.shifts.map( ( { value, sources } ) => [
			value.toFixed( 4 ),
			escapeText( sources.join( ", " ) || "-" )
		] )
	);
	const timing = table(
		[ "User timing", "Kind", "Start", "Duration" ],
		profile.javascript.userTiming.map( ( { name, kind, start, duration } ) => [
			escapeText( name ),
			kind,
			`${Math.round( start )} ms`,
			`${Math.round( duration )} ms`
		] )
	);
	return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>Profile - ${escapeText( profile.title || profile.url )}</title>
<style>${reportCss}</style>
<header class="top"><h1>${escapeText( profile.title || profile.url )}</h1><p class="muted">${
		escapeText( profile.url )
	} - ${new Date( profile.createdAt ).toLocaleString()}${
		profile.label ? ` - ${escapeText( profile.label )}` : ""
	}</p></header>
<main>
<section id="summary"><h2>Summary</h2><div class="cards">${cards}</div></section>
<section id="shifts"><h2>Layout shifts</h2>${shifts}</section>
<section id="javascript"><h2>JavaScript</h2><h3>Long animation frames</h3>${frames}${
		functions.length > 0 ? `<h3>Time per function</h3>${functionTimes}` : ""
	}<h3>Script time by file</h3>${scriptTime}<h3>Marks and measures</h3>${timing}<p>Slowest interaction: ${
		profile.javascript.interactionToNextPaint === null
			? "none recorded"
			: `${Math.round( profile.javascript.interactionToNextPaint )} ms on <code>${
				escapeText( profile.javascript.interactionTarget )
			}</code>`
	}</p></section>
<section id="wasm"><h2>WebAssembly</h2>${wasm}</section>
<section id="css"><h2>CSS</h2><div class="cards">
<div class="card"><span class="muted">Style sheets</span><b>${css.sheets}</b></div>
<div class="card"><span class="muted">Rules</span><b>${css.rules}</b></div>
<div class="card"><span class="muted">Selectors</span><b>${css.selectors}</b></div>
<div class="card"><span class="muted">Custom properties</span><b>${css.customProperties}</b></div>
<div class="card"><span class="muted">@layer blocks</span><b>${css.layers}</b></div>
<div class="card"><span class="muted">Unused rules</span><b>${css.unusedRules}</b></div>
<div class="card"><span class="muted">Unused bytes</span><b>${
		formatMetric( css.unusedBytes, "bytes" )
	}</b></div>
<div class="card"><span class="muted">Highest specificity</span><b>${css.maxSpecificity}</b></div>
</div><p>Highest specificity: <code>${escapeText( css.maxSpecificitySelector )}</code> - average ${
		css.averageSpecificity.toFixed( 1 )
	}${
		css.unreadableSheets > 0
			? ` - ${css.unreadableSheets} cross-origin sheet(s) not read`
			: ""
	}</p><h3>Unused, for example</h3>${
		table(
			[ "Rule" ],
			css.unusedSample.map( ( rule ) => [ `<code>${escapeText( rule )}</code>` ] )
		)
	}</section>
<section id="visuals"><h2>Visuals</h2><div class="strip">${
		profile
			.visuals
			.filmstrip
			.map( ( { at, image } ) =>
				`<figure><img src="${image}" alt=""><figcaption class="muted">${at} ms</figcaption></figure>`
			)
			.join( "" )
	}</div>${
		profile.visuals.final
			? `<h3>Final</h3><img class="final" src="${profile.visuals.final}" alt="">`
			: ""
	}</section>
</main>
</html>
`;
};
