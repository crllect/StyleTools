import { splitAtTopLevel } from "./cssText";

type VariableCall = { name: string; fallback: string | null };

export const replaceVariables = ( text: string, replace: ( call: VariableCall ) => string ) => {
	let result = "";
	let index = 0;
	while ( index < text.length ) {
		const start = text.indexOf( "var(", index );
		if ( start === -1 ) break;
		let depth = 1;
		let end = start + 4;
		while ( end < text.length && depth > 0 ) {
			if ( text[end] === "(" ) depth++;
			else if ( text[end] === ")" ) depth--;
			end++;
		}
		const inside = text.slice( start + 4, end - 1 );
		const comma = splitAtTopLevel( inside, ( character ) => character === "," );
		const name = ( comma.parts[0] ?? "" ).trim();
		const fallback = comma.parts.length > 1
			? inside.slice( inside.indexOf( "," ) + 1 ).trim()
			: null;
		result += text.slice( index, start ) + replace( { name, fallback } );
		index = end;
	}
	return result + text.slice( index );
};

export const variableNamesIn = ( text: string ) => {
	const names: string[] = [];
	replaceVariables( text, ( { name } ) => {
		names.push( name );
		return "";
	} );
	return names;
};
