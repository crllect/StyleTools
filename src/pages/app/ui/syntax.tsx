import { For, createMemo } from "solid-js";

const syntaxClass = {
	property: "syntaxProperty",
	function: "syntaxFunction",
	number: "syntaxNumber",
	string: "syntaxString",
	keyword: "syntaxKeyword",
	punctuation: "syntaxPunctuation",
	comment: "syntaxComment",
	tag: "syntaxTag",
	id: "syntaxId",
	class: "syntaxClass"
} as const;

type TokenKind = keyof typeof syntaxClass;

type Token = { kind: TokenKind | null; text: string };

const tokenize = (
	text: string,
	pattern: RegExp,
	kindOf: ( match: RegExpMatchArray ) => TokenKind | null
) => {
	const tokens: Token[] = [];
	let last = 0;
	for ( const match of text.matchAll( pattern ) ) {
		const start = match.index ?? 0;
		if ( start > last ) tokens.push( { kind: null, text: text.slice( last, start ) } );
		tokens.push( { kind: kindOf( match ), text: match[0] } );
		last = start + match[0].length;
	}
	if ( last < text.length ) tokens.push( { kind: null, text: text.slice( last ) } );
	return tokens;
};

const cssRules: readonly (readonly [ TokenKind, RegExp ])[] = [
	[ "comment", /\/\*[\s\S]*?\*\// ],
	[ "string", /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/ ],
	[ "property", /--[\w-]+(?=\s*:)|[a-z-]+(?=\s*:(?!:))/ ],
	[ "function", /[\w-]+(?=\()/ ],
	[ "number", /#[\da-f]{3,8}\b|-?(?:\d+\.?\d*|\.\d+)(?:[a-z%]+)?/ ],
	[ "keyword", /!important|-?[a-z][\w-]*/ ],
	[ "punctuation", /[{}:;,()]/ ]
];

const cssPattern = new RegExp(
	cssRules.map( ( [ , rule ] ) => `(${rule.source})` ).join( "|" ),
	"gi"
);

const cssKindOf = ( match: RegExpMatchArray ) =>
	cssRules[match.slice( 1 ).findIndex( ( group ) => group !== undefined )]?.[0] ?? null;

const markupRules: readonly (readonly [ TokenKind, RegExp ])[] = [
	[ "comment", /<!--[\s\S]*?-->|\{\/\*[\s\S]*?\*\/\}/ ],
	[ "punctuation", /<\/?|\/?>/ ],
	[ "tag", /(?<=<\/?)[a-zA-Z][\w.-]*/ ],
	[ "string", /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`[^`]*`/ ],
	[ "property", /[a-zA-Z_:@][\w:.-]*(?==)/ ],
	[ "keyword", /\b(?:export|const|return|props)\b|\{\.\.\.props\}/ ],
	[ "punctuation", /=>|[=(){}]/ ]
];

const markupPattern = new RegExp(
	markupRules.map( ( [ , rule ] ) => `(${rule.source})` ).join( "|" ),
	"g"
);

const markupKindOf = ( match: RegExpMatchArray ) =>
	markupRules[match.slice( 1 ).findIndex( ( group ) => group !== undefined )]?.[0] ?? null;

const selectorPattern = /^[a-z][\w-]*|#[\w-]+|\.[\w-]+/gi;

const selectorKindOf = ( match: RegExpMatchArray ): TokenKind => {
	if ( match[0].startsWith( "#" ) ) return "id";
	if ( match[0].startsWith( "." ) ) return "class";
	return "tag";
};

const Tokens = ( props: { tokens: Token[] } ) => (
	<For each={ props.tokens }>
		{ ( token ) =>
			token.kind
				? (
					<span class={ syntaxClass[token.kind] }>
						{ token.text }
					</span>
				)
				: token.text }
	</For>
);

export const CssCode = ( props: { css: string; label?: string } ) => {
	const tokens = createMemo( () => tokenize( props.css, cssPattern, cssKindOf ) );
	return (
		<pre class="code" aria-label={ props.label }>
			<Tokens tokens={ tokens() } />
		</pre>
	);
};

export const MarkupCode = ( props: { markup: string; label?: string } ) => {
	const tokens = createMemo( () => tokenize( props.markup, markupPattern, markupKindOf ) );
	return (
		<pre class="code" aria-label={ props.label }>
			<Tokens tokens={ tokens() } />
		</pre>
	);
};

export const SelectorText = ( props: { selector: string } ) => {
	const tokens = createMemo( () => tokenize( props.selector, selectorPattern, selectorKindOf ) );
	return <Tokens tokens={ tokens() } />;
};
