import { htmlElement } from "../html";
const copyWithSelection = ( text: string ) => {
	const scratch = htmlElement( "textarea" );
	scratch.value = text;
	scratch.style.cssText = "position: fixed; opacity: 0; pointer-events: none;";
	document.documentElement.append( scratch );
	scratch.select();
	document.execCommand( "copy" );
	scratch.remove();
};

export const copyText = async ( text: string ) => {
	try {
		await navigator.clipboard.writeText( text );
	} catch {
		copyWithSelection( text );
	}
};
