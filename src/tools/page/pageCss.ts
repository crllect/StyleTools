import { allShadowRoots } from "../../core/frames/shadowRoots";
import { isOwnSheet } from "../../core/styles/ownSheets";

type Stash = { root: Document | ShadowRoot; disabled: CSSStyleSheet[]; adopted: CSSStyleSheet[] };

const disableIn = ( root: Document | ShadowRoot ): Stash => {
	const disabled = [ ...root.styleSheets ].filter( ( sheet ) =>
		!sheet.disabled && !isOwnSheet( sheet )
	);
	const adopted = [ ...root.adoptedStyleSheets ];
	for ( const sheet of disabled ) sheet.disabled = true;
	root.adoptedStyleSheets = adopted.filter( isOwnSheet );
	return { root, disabled, adopted };
};

const restore = ( { root, disabled, adopted }: Stash ) => {
	for ( const sheet of disabled ) sheet.disabled = false;
	const addedSince = root.adoptedStyleSheets.filter( ( sheet ) => !adopted.includes( sheet ) );
	root.adoptedStyleSheets = [ ...adopted, ...addedSince ];
};

export const createPageCssSwitch = () => {
	let stashes: Stash[] = [];

	const disable = () => {
		if ( stashes.length > 0 ) return;
		stashes = [ document, ...allShadowRoots() ].map( disableIn );
	};

	const enable = () => {
		stashes.forEach( restore );
		stashes = [];
	};

	return { disable, enable };
};
