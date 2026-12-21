const ownSheets = new WeakSet<CSSStyleSheet>();
export const ownStyleIdPrefix = "st-";

export const markOwnSheet = ( sheet: CSSStyleSheet ) => {
	ownSheets.add( sheet );
	return sheet;
};

export const isOwnSheet = ( sheet: CSSStyleSheet ) =>
	ownSheets.has( sheet )
	|| ( sheet.ownerNode instanceof Element && sheet.ownerNode.id.startsWith( ownStyleIdPrefix ) );
