export const scriptTokenKinds = [
	"comment",
	"string",
	"number",
	"keyword",
	"function",
	"property",
	"punctuation"
] as const;

export type ScriptTokenKind = typeof scriptTokenKinds[number];

export type ScriptToken = { kind: ScriptTokenKind; start: number; end: number };

const keywords = new Set( [
	"async",
	"await",
	"break",
	"case",
	"catch",
	"class",
	"const",
	"continue",
	"debugger",
	"default",
	"delete",
	"do",
	"else",
	"export",
	"extends",
	"false",
	"finally",
	"for",
	"from",
	"function",
	"if",
	"import",
	"in",
	"instanceof",
	"let",
	"new",
	"null",
	"of",
	"return",
	"static",
	"super",
	"switch",
	"this",
	"throw",
	"true",
	"try",
	"typeof",
	"undefined",
	"var",
	"void",
	"while",
	"with",
	"yield"
] );

const keywordsBeforeExpression = new Set( [
	"await",
	"case",
	"delete",
	"do",
	"else",
	"in",
	"instanceof",
	"new",
	"of",
	"return",
	"throw",
	"typeof",
	"void",
	"yield"
] );

const groups = [
	[ "comment", /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/ ],
	[ "string", /"(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?|`(?:[^`\\]|\\[\s\S])*`?/ ],
	[
		"number",
		/\b(?:0[xX][\da-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|\d[\d_]*(?:\.[\d_]*)?(?:[eE][+-]?\d+)?)n?\b|\.\d[\d_]*(?:[eE][+-]?\d+)?\b/
	],
	[ "identifier", /[A-Za-z_$][\w$]*/ ],
	[ "punctuation", /=>|\.\.\.|[{}()[\];,.:?]/ ],
	[ "operator", /[=!<>+\-*%&|^~]+|\/=?/ ]
] as const;

type GroupName = typeof groups[number][0];

const scriptPattern = new RegExp(
	groups.map( ( [ , rule ] ) => `(${rule.source})` ).join( "|" ),
	"g"
);
const regexLiteral = /\/(?![*/])(?:[^/\\\n[]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\/[dgimsuvy]*/y;
const callAhead = /\s*\(/y;
const keyAhead = /\s*:(?!:)/y;
const metadataKey = /^(\/\/\s*)(@[\w:-]+)/;
const charactersBeforeRegex = new Set( [ ..."(,=:[!&|?{};+-*%<>~^" ] );

const groupOf = ( match: RegExpExecArray ): GroupName | undefined =>
	groups[match.slice( 1 ).findIndex( ( group ) => group !== undefined )]?.[0];

const isAhead = ( pattern: RegExp, code: string, index: number ) => {
	pattern.lastIndex = index;
	return pattern.test( code );
};

const regexAllowedAfter = ( previous: string | null ) =>
	previous === null
	|| charactersBeforeRegex.has( previous.at( -1 ) ?? "" )
	|| keywordsBeforeExpression.has( previous );

const regexAt = ( code: string, index: number ) => {
	regexLiteral.lastIndex = index;
	return regexLiteral.exec( code )?.[0] ?? null;
};

const commentTokens = ( text: string, start: number ): ScriptToken[] => {
	const metadata = metadataKey.exec( text );
	if ( !metadata?.[1] || !metadata[2] ) {
		return [ {
			kind: "comment",
			start,
			end: start + text.length
		} ];
	}
	const keyStart = start + metadata[1].length;
	const keyEnd = keyStart + metadata[2].length;
	return [
		{ kind: "comment", start, end: keyStart },
		{ kind: "property", start: keyStart, end: keyEnd },
		...( keyEnd < start + text.length
			? [ { kind: "comment" as const, start: keyEnd, end: start + text.length } ]
			: [] )
	];
};

const identifierKind = ( name: string, code: string, end: number ): ScriptTokenKind | null => {
	if ( keywords.has( name ) ) return "keyword";
	if ( isAhead( callAhead, code, end ) ) return "function";
	if ( isAhead( keyAhead, code, end ) ) return "property";
	return null;
};

export const scriptTokens = ( code: string ): ScriptToken[] => {
	const tokens: ScriptToken[] = [];
	const pattern = new RegExp( scriptPattern );
	let previous: string | null = null;
	for ( let match = pattern.exec( code ); match; match = pattern.exec( code ) ) {
		const [ text ] = match;
		const start = match.index;
		const end = start + text.length;
		const group = groupOf( match );
		if ( group === "comment" ) {
			tokens.push( ...commentTokens( text, start ) );
			continue;
		}
		if ( group === "operator" && text.startsWith( "/" ) && regexAllowedAfter( previous ) ) {
			const literal = regexAt( code, start );
			if ( literal ) {
				tokens.push( { kind: "string", start, end: start + literal.length } );
				pattern.lastIndex = start + literal.length;
				previous = "regex";
				continue;
			}
		}
		previous = text;
		if ( group === "identifier" ) {
			const kind = identifierKind( text, code, end );
			if ( kind ) tokens.push( { kind, start, end } );
		} else if ( group === "string" || group === "number" || group === "punctuation" ) {
			tokens.push( { kind: group, start, end } );
		}
	}
	return tokens;
};
