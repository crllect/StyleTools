import { createEffect, onCleanup } from "solid-js";
import type { ScriptTokenKind } from "./scriptSyntax";
import { scriptTokenKinds, scriptTokens } from "./scriptSyntax";

const maxHighlightedLength = 200_000;

const highlightNameOf = ( kind: ScriptTokenKind ) => `script-${kind}`;

const createScriptPaint = ( text: Text ) => {
	const highlights = new Map( scriptTokenKinds.map( ( kind ) => [ kind, new Highlight() ] ) );
	highlights.forEach( ( highlight, kind ) =>
		CSS.highlights.set( highlightNameOf( kind ), highlight )
	);

	const paint = ( code: string ) => {
		text.data = `${code}\n`;
		highlights.forEach( ( highlight ) => highlight.clear() );
		if ( code.length > maxHighlightedLength ) return;
		for ( const token of scriptTokens( code ) ) {
			const range = new Range();
			range.setStart( text, token.start );
			range.setEnd( text, token.end );
			highlights.get( token.kind )?.add( range );
		}
	};

	const release = () =>
		highlights.forEach( ( highlight, kind ) => {
			const name = highlightNameOf( kind );
			if ( CSS.highlights.get( name ) === highlight ) CSS.highlights.delete( name );
		} );

	return { paint, release };
};

const insertTab = ( event: KeyboardEvent ) => {
	if ( event.key !== "Tab" || event.shiftKey ) return;
	event.preventDefault();
	document.execCommand( "insertText", false, "\t" );
};

export const CodeEditor = (
	props: { code: string; label: string; ref: ( editor: HTMLTextAreaElement ) => void }
) => {
	const text = document.createTextNode( "" );
	const scriptPaint = createScriptPaint( text );
	let mirror: HTMLPreElement | undefined;
	let editor: HTMLTextAreaElement | undefined;

	const followScroll = () => {
		if ( mirror && editor ) mirror.scrollTop = editor.scrollTop;
	};

	const repaint = () => {
		if ( !editor ) return;
		scriptPaint.paint( editor.value );
		followScroll();
	};

	createEffect( () => {
		if ( !editor ) return;
		editor.value = props.code;
		repaint();
	} );
	onCleanup( scriptPaint.release );

	return (
		<div class="codeEditor">
			<pre ref={ mirror } class="codeEditorText" aria-hidden="true">
				{ text }
			</pre>
			<textarea
				ref={ ( element ) => {
					editor = element;
					props.ref( element );
				} }
				class="scriptEditor"
				aria-label={ props.label }
				spellcheck={ false }
				onInput={ repaint }
				onScroll={ followScroll }
				onKeyDown={ insertTab }
			/>
		</div>
	);
};
