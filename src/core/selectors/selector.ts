import { readableClassesOf } from "./classNames";
import { createSelectors } from "./selectorCore";

export {
	resolveDeepSelector
} from "./selectorCore";

export const { shortNameOf, selectorFor, deepSelectorFor } = createSelectors( readableClassesOf );
