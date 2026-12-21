import type { LibraryEntry, LoadedEntry } from "../library/model";
import { standaloneDocument } from "../library/model";
import type { ComponentCapture } from "../shared/capture/components";
import { previewDocumentOf, previewPadding, stateCaptionOf } from "../shared/capture/components";
import { screenHtmlOf } from "../shared/capture/screens";
import type { Token } from "../shared/tokens/tokens";
import { groupOfToken, modeLabelOf, pathText, tokenGroupTitles } from "../shared/tokens/tokens";

const anatomyRoom = 36;

const escapeText = ( text: string ) =>
	text.replaceAll( "&", "&amp;" ).replaceAll( "<", "&lt;" ).replaceAll( ">", "&gt;" );

const escapeAttribute = ( text: string ) => escapeText( text ).replaceAll( "\"", "&quot;" );

const slug = ( text: string ) =>
	text.toLowerCase().replace( /[^a-z\d]+/g, "-" ).replace( /^-|-$/g, "" ) || "item";

const frame = ( html: string, height: number, title: string ) =>
	`<iframe class="preview" sandbox="" title="${escapeAttribute( title )}" style="height: ${
		Math.ceil( height )
	}px" srcdoc="${escapeAttribute( html )}"></iframe>`;

const specCss = `
* { box-sizing: border-box; }
body { margin: 0; font: 14px/1.5 system-ui, sans-serif; color: #1b1f2a; background: #f6f7f9; }
header.top { padding: 40px 48px 24px; background: #ffffff; border-bottom: 1px solid #e3e5ea; }
header.top h1 { margin: 0 0 4px; font-size: 28px; }
header.top p { margin: 0; color: #5b6170; }
nav.toc { display: flex; gap: 20px; padding: 12px 48px; background: #ffffff; border-bottom: 1px solid #e3e5ea; position: sticky; top: 0; }
nav.toc a { color: #3355dd; text-decoration: none; }
main { padding: 32px 48px 64px; display: flex; flex-direction: column; gap: 56px; }
section > h2 { margin: 0 0 16px; font-size: 20px; }
h3 { margin: 0 0 8px; font-size: 16px; }
.muted { color: #5b6170; }
table { border-collapse: collapse; width: 100%; background: #ffffff; border: 1px solid #e3e5ea; border-radius: 8px; }
th, td { padding: 6px 12px; text-align: left; border-bottom: 1px solid #eef0f3; vertical-align: top; }
th { font-weight: 600; color: #5b6170; font-size: 12px; text-transform: uppercase; letter-spacing: .04em; }
td code { font: 12px ui-monospace, monospace; }
.swatch { display: inline-block; width: 18px; height: 18px; border-radius: 4px; border: 1px solid rgb(0 0 0 / .1); vertical-align: middle; }
.component { background: #ffffff; border: 1px solid #e3e5ea; border-radius: 10px; padding: 20px; display: flex; flex-direction: column; gap: 16px; }
.states { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 16px; }
.states figure { margin: 0; }
.states figcaption { font-size: 12px; color: #5b6170; margin-top: 4px; }
iframe.preview { display: block; width: 100%; border: 1px solid #e3e5ea; border-radius: 6px; background: #ffffff; }
pre { margin: 0; padding: 12px; overflow: auto; tab-size: 4; font: 12px/1.5 ui-monospace, monospace; background: #f6f7f9; border-radius: 6px; }
details summary { cursor: pointer; color: #3355dd; margin-bottom: 8px; }
.shot { max-width: 100%; overflow: auto; border: 1px solid #e3e5ea; border-radius: 8px; background: #ffffff; }
.list { display: flex; flex-direction: column; gap: 24px; }
img.picture { max-width: 100%; border: 1px solid #e3e5ea; border-radius: 6px; }
`;

const tokensSection = ( tokens: Token[] ) => {
	if ( tokens.length === 0 ) return "";
	const groups = tokenGroupTitles.flatMap( ( title ) => {
		const inGroup = tokens.filter( ( token ) => groupOfToken( token ) === title );
		if ( inGroup.length === 0 ) return [];
		const rows = inGroup
			.map( ( token ) =>
				`<tr><td>${
					token.hex ? `<span class="swatch" style="background: ${token.hex}"></span>` : ""
				}</td><td><code>${escapeText( token.name )}</code></td><td>${
					escapeText( pathText( token.path ) )
				}</td><td><code>${escapeText( token.resolved )}</code></td><td>${
					token
						.modes
						.map( ( mode ) =>
							`<code>${escapeText( `${modeLabelOf( mode )}: ${mode.value}` )}</code>`
						)
						.join( "<br>" )
				}</td></tr>`
			)
			.join( "" );
		return [
			`<h3>${title}</h3><table><tr><th></th><th>Variable</th><th>Name</th><th>Value</th><th>Other modes</th></tr>${rows}</table>`
		];
	} );
	return `<section id="tokens"><h2>Tokens</h2><div class="list">${
		groups.join( "" )
	}</div></section>`;
};

const componentArticle = ( entry: LibraryEntry, capture: ComponentCapture ) => {
	const height = capture.size.height + previewPadding * 2;
	const states = capture
		.statesWithStyles
		.map( ( state ) =>
			`<figure>${
				frame(
					previewDocumentOf( capture, state ),
					height,
					`${capture.name} ${stateCaptionOf( capture, state )}`
				)
			}<figcaption>${stateCaptionOf( capture, state )}</figcaption></figure>`
		)
		.join( "" );
	const anatomy = frame(
		previewDocumentOf( capture, "default", { showAnatomy: true } ),
		height + anatomyRoom,
		`${capture.name} anatomy`
	);
	const variants = capture
		.variants
		.map( ( variant ) =>
			`<figure>${
				frame( previewDocumentOf( capture, "default", { variant } ), height, variant.name )
			}<figcaption>${
				escapeText( variant.name )
			} - ${variant.count} on the page</figcaption></figure>`
		)
		.join( "" );
	return `<article class="component" id="${slug( entry.name )}-${
		entry.id.slice( 0, 6 )
	}"><div><h3>${escapeText( entry.name )}</h3><span class="muted">${
		escapeText( capture.kind )
	} - ${Math.round( capture.size.width )} × ${Math.round( capture.size.height )}</span></div>${
		capture.image
			? `<img class="picture" src="${capture.image}" alt="${escapeAttribute( entry.name )}">`
			: ""
	}<div class="states">${states}</div>${
		variants ? `<h3>Variants</h3><div class="states">${variants}</div>` : ""
	}<h3>Anatomy</h3>${anatomy}<details><summary>CSS</summary><pre>${
		escapeText( capture.code.css )
	}</pre></details><details><summary>HTML</summary><pre>${
		escapeText( capture.code.html )
	}</pre></details></article>`;
};

const componentsSection = ( entries: LoadedEntry[] ) => {
	const articles = entries.flatMap( ( { entry, content } ) =>
		content.component ? [ componentArticle( entry, content.component ) ] : []
	);
	return articles.length === 0
		? ""
		: `<section id="components"><h2>Components</h2><div class="list">${
			articles.join( "" )
		}</div></section>`;
};

const screensSection = ( entries: LoadedEntry[] ) => {
	const shots = entries.flatMap( ( { entry, content } ) =>
		content.screen
			? [
				`<figure><h3>${escapeText( entry.name )}</h3><div class="shot">${
					screenHtmlOf( content.screen )
				}</div></figure>`
			]
			: []
	);
	return shots.length === 0
		? ""
		: `<section id="screens"><h2>Screens</h2><div class="list">${
			shots.join( "" )
		}</div></section>`;
};

const othersSection = ( entries: LoadedEntry[] ) => {
	const others = entries.filter( ( { content } ) =>
		!content.component
		&& !content.screen
		&& !content.tokens
		&& !content.recording
		&& !content.page
	);
	return others.length === 0
		? ""
		: `<section id="other"><h2>Other saves</h2><div class="list">${
			others
				.map( ( { entry, content } ) =>
					`<figure><h3>${escapeText( entry.name )}</h3>${
						frame( standaloneDocument( content ), entry.size.height + 16, entry.name )
					}</figure>`
				)
				.join( "" )
		}</div></section>`;
};

export const specOf = ( site: string, entries: LoadedEntry[] ) => {
	const tokens = entries.find( ( { content } ) => content.tokens )?.content.tokens ?? [];
	const sections = [
		tokensSection( tokens ),
		componentsSection( entries ),
		screensSection( entries ),
		othersSection( entries )
	]
		.filter( Boolean );
	const links = [
		[ "tokens", "Tokens", tokens.length ],
		[
			"components",
			"Components",
			entries.filter( ( { content } ) => content.component ).length
		],
		[ "screens", "Screens", entries.filter( ( { content } ) => content.screen ).length ]
	]
		.filter( ( [ , , count ] ) => Number( count ) > 0 )
		.map( ( [ id, label, count ] ) => `<a href="#${id}">${label} ${count}</a>` );
	const date = new Date().toLocaleDateString( undefined, { dateStyle: "long" } );
	return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeText( site )} spec</title>
<style>${specCss}</style>
<header class="top"><h1>${
		escapeText( site )
	}</h1><p>Design spec - ${date} - made with StyleTools</p></header>
<nav class="toc">${links.join( "" )}</nav>
<main>${sections.join( "" )}</main>
</html>
`;
};
