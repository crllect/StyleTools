import { createSelectors } from "./selectorCore";

const maxClasses = 2;

export const { shortNameOf, deepSelectorFor } = createSelectors( ( element ) =>
	[ ...element.classList ].slice( 0, maxClasses )
);
