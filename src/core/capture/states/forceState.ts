import type { ComponentState } from "../../../shared/capture/components";
import { settleTransitionsWithin } from "../../../tools/rip/computed";
import { parentAcrossShadows } from "../../frames/shadowRoots";
import { htmlElement } from "../../html";
import { loosenSelector, matchesWithin, splitSelectorList } from "../../selectors/selectorParsing";
import { absolutizeCssUrls, blockCss, declarationsOf } from "../../styles/cssText";
import { overrideInlineStyle } from "../../styles/inlineStyle";
import { markOwnSheet } from "../../styles/ownSheets";
import type { RefetchedSheet, SheetPlace, StyleSheetWalk, WalkedRule } from "../../styles/styleSheets";
import { styleOf, wrapInContext } from "../../styles/styleSheets";
import type { ForcedFlag } from "./forcedSelectors";
import { anyForcedPseudo, flagsOnAncestors, flagsOnElement, forceAttribute, forcedSelectorOf, negatesForcedState, withNegatedStatesForced } from "./forcedSelectors";

export {
	flagsOnAncestors,
	flagsOnElement
};
import { declarationsIn } from "../css/tokenize";

const forcingAttribute = "data-st-forcing";
const hostSelector = /:host(?:-context)?(?![\w-])/;
const quietCss =
	`[${forcingAttribute}], [${forcingAttribute}]::before, [${forcingAttribute}]::after, [${forcingAttribute}] *, [${forcingAttribute}] *::before, [${forcingAttribute}] *::after { transition: none !important; }`;

type Scope = Document | ShadowRoot;

export type SheetSwap = { sheet: CSSStyleSheet; copy: CSSStyleSheet; place: SheetPlace };

export type ForcedCss = {
	sheets: ReadonlyMap<Scope, string>;
	negatingRules: CSSStyleRule[];
	swaps: SheetSwap[];
};

export const canChangeState = ( forcedCss: ForcedCss, state: ComponentState ) => {
	const css = [ ...forcedCss.sheets.values() ].join( "\n" );
	return state === "disabled"
		|| [ ...flagsOnElement[state], ...flagsOnAncestors[state] ].some( ( flag ) =>
			css.includes( `${forceAttribute}~="${flag}"` )
		);
};

const longhandsByProperty = new Map<string, string[]>();
let scratchStyle: CSSStyleDeclaration | null = null;

const longhandsOf = ( property: string ) => {
	const known = longhandsByProperty.get( property );
	if ( known ) return known;
	scratchStyle ??= document.createElement( "div" ).style;
	scratchStyle.cssText = "";
	scratchStyle.setProperty( property, "inherit" );
	const longhands = [ ...scratchStyle ];
	const result = longhands.length > 0 ? longhands : [ property ];
	longhandsByProperty.set( property, result );
	return result;
};

const declaredIn = ( style: CSSStyleDeclaration ) => {
	const listed = [ ...style ].filter( ( property ) => style.getPropertyValue( property ) !== "" );
	const isListed = new Set( listed );
	const pending = declarationsIn( style.cssText ).filter( ( { property } ) =>
		!isListed.has( property )
		&& longhandsOf( property ).some( ( longhand ) => !isListed.has( longhand ) )
	);
	return { listed, pending };
};

const longhandsDeclaredBy = ( style: CSSStyleDeclaration ) => {
	const { listed, pending } = declaredIn( style );
	return [ ...listed, ...pending.flatMap( ( { property } ) => longhandsOf( property ) ) ];
};

const overlappingDeclarations = (
	style: CSSStyleDeclaration,
	longhands: ReadonlySet<string>,
	baseUrl: string
) => {
	const { listed, pending } = declaredIn( style );
	return [
		...listed
			.filter( ( property ) => longhands.has( property ) )
			.map( ( property ) =>
				`${property}: ${absolutizeCssUrls( style.getPropertyValue( property ), baseUrl )}${
					style.getPropertyPriority( property ) ? " !important" : ""
				};`
			),
		...pending
			.filter( ( { property } ) =>
				longhandsOf( property ).some( ( longhand ) => longhands.has( longhand ) )
			)
			.map( ( { property, value } ) =>
				`${property}: ${absolutizeCssUrls( value, baseUrl )};`
			)
	];
};

const anonymousLayer = "@layer";
const trailingPseudoElement =
	/(?:::[\w-]+(?:\([^)]*\))?|:(?:before|after|first-line|first-letter))$/i;

const withoutSpecificity = ( selector: string ) => {
	const pseudoElement = trailingPseudoElement.exec( selector );
	return pseudoElement
		? `:where(${selector.slice( 0, pseudoElement.index )})${pseudoElement[0]}`
		: `:where(${selector})`;
};

const copiedBlock = ( context: string[], selectors: string[], declarations: string[] ) => {
	const isInAnonymousLayer = context.includes( anonymousLayer );
	return wrapInContext(
		isInAnonymousLayer ? context.filter( ( prelude ) => prelude !== anonymousLayer ) : context,
		blockCss(
			( isInAnonymousLayer ? selectors.map( withoutSpecificity ) : selectors ).join( ",\n" ),
			declarations
		)
	);
};

export const forcedRulesCss = ( rules: WalkedRule[], keeps: ( selector: string ) => boolean ) => {
	const stateLonghands = new Set<string>();
	const blocks: string[] = [];
	for ( const { rule, selector, context, baseUrl } of rules ) {
		const style = styleOf( rule );
		if ( !style || selector === null ) continue;
		const parts = splitSelectorList( selector );
		const copied = stateLonghands.size > 0
			? overlappingDeclarations( style, stateLonghands, baseUrl )
			: [];
		const plainParts = copied.length > 0
			? parts.filter( ( part ) => !anyForcedPseudo.test( part ) && keeps( part ) )
			: [];
		if ( plainParts.length > 0 ) blocks.push( copiedBlock( context, plainParts, copied ) );
		const stateParts = anyForcedPseudo.test( selector )
			? parts.filter( ( part ) => anyForcedPseudo.test( part ) && keeps( part ) )
			: [];
		if ( stateParts.length === 0 ) continue;
		blocks.push(
			copiedBlock(
				context,
				stateParts.map( ( part ) => forcedSelectorOf( part ) ),
				declarationsOf( style, baseUrl )
			)
		);
		longhandsDeclaredBy( style ).forEach( ( longhand ) => stateLonghands.add( longhand ) );
	}
	return blocks.join( "\n" );
};

const scopeOf = ( root: Element ): Scope => {
	const scope = root.getRootNode();
	return scope instanceof ShadowRoot ? scope : document;
};

const isWithin = ( root: Element, element: Element ) => {
	for (
		let current: Element | null = element;
		current;
		current = parentAcrossShadows( current )
	) {
		if ( current === root ) return true;
	}
	return false;
};

const negatingRulesAround = ( rule: CSSRule ) => {
	const negating: CSSStyleRule[] = [];
	for ( let current: CSSRule | null = rule; current; current = current.parentRule ) {
		if ( current instanceof CSSStyleRule && negatesForcedState( current.selectorText ) ) {
			negating.push( current );
		}
	}
	return negating;
};

export const negatingRulesOf = (
	scopeRules: WalkedRule[],
	keeps: ( selector: string ) => boolean
) => [
	...new Set(
		scopeRules.flatMap( ( { rule, selector } ) =>
			selector !== null
				&& negatesForcedState( selector )
				&& splitSelectorList( selector ).some( keeps )
				? negatingRulesAround( rule )
				: []
		)
	)
];

export const swapsFor = (
	refetched: RefetchedSheet[],
	negatingRules: CSSStyleRule[]
): SheetSwap[] => {
	const negatedCopies = new Set( negatingRules.map( ( rule ) => rule.parentStyleSheet ) );
	return refetched.flatMap( ( { sheet, copy, isComplete, place } ): SheetSwap[] => {
		if ( !isComplete || !place || !negatedCopies.has( copy ) ) return [];
		if ( place.kind === "link" ) {
			return place.link.sheet === sheet && place.link.isConnected
				? [ { sheet, copy, place } ]
				: [];
		}
		return place.rule.parentStyleSheet !== null
				&& place.rule.styleSheet === sheet
				&& place.owner.isConnected
			? [ { sheet, copy, place } ]
			: [];
	} );
};

const swappedSheetAttribute = "data-st-forced-sheet";
let probeCount = 0;

const probeTargetOf = ( root: Node ) =>
	root instanceof ShadowRoot
		? { selector: ":host", element: root.host }
		: { selector: ":root", element: document.documentElement };

const appliesToPage = ( style: HTMLStyleElement, root: Node ) => {
	if ( !style.sheet ) return false;
	const { selector, element } = probeTargetOf( root );
	if ( !element ) return false;
	const property = `--st-forced-sheet-probe-${++probeCount}`;
	try {
		const index = style.sheet.cssRules.length;
		style.sheet.insertRule( `${selector} { ${property}: 1 !important; }`, index );
		const applied = getComputedStyle( element ).getPropertyValue( property ).trim() === "1";
		style.sheet.deleteRule( index );
		return applied;
	} catch {
		return false;
	}
};

const swappedCssOf = ( copy: CSSStyleSheet, baseUrl: string ) =>
	[ ...copy.cssRules ]
		.map( ( rule ) => absolutizeCssUrls( rule.cssText, baseUrl ) )
		.join( "\n" );

export const swapSheets = ( swaps: SheetSwap[], rewritten: CSSStyleRule[] ) => {
	const rewrittenCopies = new Set( rewritten.map( ( rule ) => rule.parentStyleSheet ) );
	const restores = swaps.flatMap( ( { sheet, copy, place } ) => {
		if ( !rewrittenCopies.has( copy ) ) return [];
		const owner = place.kind === "link" ? place.link : place.owner;
		if ( !owner.isConnected ) return [];
		if ( place.kind === "link" && ( sheet.disabled || place.link.sheet !== sheet ) ) return [];
		if ( place.kind === "import" && place.rule.styleSheet !== sheet ) return [];
		const style = htmlElement( "style" );
		style.setAttribute( swappedSheetAttribute, "" );
		const media = place.kind === "link" ? sheet.media.mediaText : "";
		if ( media ) style.setAttribute( "media", media );
		const css = swappedCssOf( copy, sheet.href ?? document.baseURI );
		style.textContent = place.kind === "import" ? wrapInContext( place.context, css ) : css;
		if ( place.kind === "link" ) place.link.after( style );
		else place.owner.before( style );
		if ( !appliesToPage( style, owner.getRootNode() ) ) {
			style.remove();
			return [];
		}
		if ( place.kind === "link" ) {
			const wasDisabled = sheet.disabled;
			sheet.disabled = true;
			return [ () => {
				sheet.disabled = wasDisabled;
				style.remove();
			} ];
		}
		const originalMedia = place.rule.media.mediaText;
		place.rule.media.mediaText = "not all";
		return [ () => {
			place.rule.media.mediaText = originalMedia;
			style.remove();
		} ];
	} );
	return () => restores.forEach( ( restore ) => restore() );
};

export const forcedStateCss = (
	root: Element,
	{ rules, refetchedSheets }: StyleSheetWalk
): ForcedCss => {
	const ownScope = scopeOf( root );
	const rulesByScope = new Map<Scope, WalkedRule[]>();
	const isIncluded = new Map<Scope, boolean>();
	for ( const walked of rules ) {
		const scope = walked.root;
		const included = isIncluded.get( scope )
			?? ( scope === ownScope
				|| ( scope instanceof ShadowRoot && isWithin( root, scope.host ) ) );
		isIncluded.set( scope, included );
		if ( !included ) continue;
		const scopeRules = rulesByScope.get( scope ) ?? [];
		scopeRules.push( walked );
		rulesByScope.set( scope, scopeRules );
	}
	const keepsIn = ( scope: Scope ) =>
		scope === ownScope
			? ( selector: string ) =>
				( scope instanceof ShadowRoot && hostSelector.test( selector ) )
				|| matchesWithin( root, loosenSelector( selector ) )
			: () => true;
	const scopes = [ ...rulesByScope ].map( ( [ scope, scopeRules ] ) => ( {
		scope,
		scopeRules,
		keeps: keepsIn( scope )
	} ) );
	const negatingRules = scopes.flatMap( ( { scopeRules, keeps } ) =>
		negatingRulesOf( scopeRules, keeps )
	);
	return {
		sheets: new Map(
			scopes
				.map( ( { scope, scopeRules, keeps } ) =>
					[ scope, forcedRulesCss( scopeRules, keeps ) ] as const
				)
				.filter( ( [ , css ] ) => css !== "" )
		),
		negatingRules,
		swaps: swapsFor( refetchedSheets, negatingRules )
	};
};

export const rewriteSelectors = (
	rules: CSSStyleRule[],
	rewrite: ( selectorText: string ) => string
) => {
	const originals = rules.flatMap( ( rule ) => {
		const selectorText = rule.selectorText;
		const rewritten = rewrite( selectorText );
		if ( rewritten === selectorText ) return [];
		rule.selectorText = rewritten;
		return [ { rule, selectorText } ];
	} );
	return {
		rewritten: originals.map( ( { rule } ) => rule ),
		restore: () =>
			originals.forEach( ( { rule, selectorText } ) => {
				rule.selectorText = selectorText;
			} )
	};
};

const ancestorsOf = ( element: Element ) => {
	const ancestors: Element[] = [];
	for (
		let current = parentAcrossShadows( element );
		current;
		current = parentAcrossShadows( current )
	) {
		ancestors.push( current );
	}
	return ancestors;
};

export const withForcedState = <Result>(
	root: Element,
	state: ComponentState,
	forcedCss: ForcedCss,
	read: () => Result
): Result => {
	const ownScope = scopeOf( root );
	const adoptedSheets = new Map<Scope, CSSStyleSheet>();
	const adopt = ( scope: Scope, css: string ) => {
		const sheet = markOwnSheet( new CSSStyleSheet() );
		sheet.replaceSync( css );
		adoptedSheets.set( scope, sheet );
		scope.adoptedStyleSheets = [ ...scope.adoptedStyleSheets, sheet ];
	};
	const marked = new Map<Element, string | null>();
	const mark = ( element: Element, flags: ForcedFlag[] ) => {
		if ( flags.length === 0 ) return;
		marked.set( element, element.getAttribute( forceAttribute ) );
		element.setAttribute( forceAttribute, flags.join( " " ) );
	};
	const canBeDisabled = state === "disabled" && "disabled" in root;
	const wasDisabled = root.hasAttribute( "disabled" );
	const wasAriaDisabled = root.getAttribute( "aria-disabled" );

	root.setAttribute( forcingAttribute, "" );
	adopt( ownScope, `${quietCss}\n${forcedCss.sheets.get( ownScope ) ?? ""}` );
	for ( const [ scope, css ] of forcedCss.sheets ) {
		if ( scope !== ownScope ) adopt( scope, css );
	}
	mark( root, flagsOnElement[state] );
	ancestorsOf( root ).forEach( ( ancestor ) => mark( ancestor, flagsOnAncestors[state] ) );
	if ( state === "disabled" ) {
		if ( canBeDisabled ) root.setAttribute( "disabled", "" );
		else root.setAttribute( "aria-disabled", "true" );
	}
	const forcedFlags = new Set( [ ...flagsOnElement[state], ...flagsOnAncestors[state] ] );
	const swappedCopies = new Set<CSSStyleSheet | null>(
		forcedCss.swaps.map( ( { copy } ) => copy )
	);
	const negations = rewriteSelectors(
		forcedCss.negatingRules.filter( ( rule ) => !swappedCopies.has( rule.parentStyleSheet ) ),
		( selectorText ) => withNegatedStatesForced( selectorText, forcedFlags )
	);
	const copyNegations = rewriteSelectors(
		forcedCss.negatingRules.filter( ( rule ) => swappedCopies.has( rule.parentStyleSheet ) ),
		( selectorText ) => withNegatedStatesForced( selectorText, forcedFlags )
	);
	let restoreSwaps = () => {};
	try {
		restoreSwaps = swapSheets( forcedCss.swaps, copyNegations.rewritten );
	} finally {
		copyNegations.restore();
	}
	try {
		return read();
	} finally {
		restoreSwaps();
		negations.restore();
		for ( const [ element, previous ] of marked ) {
			if ( previous === null ) element.removeAttribute( forceAttribute );
			else element.setAttribute( forceAttribute, previous );
		}
		if ( state === "disabled" ) {
			if ( canBeDisabled && !wasDisabled ) root.removeAttribute( "disabled" );
			if ( !canBeDisabled ) {
				if ( wasAriaDisabled === null ) root.removeAttribute( "aria-disabled" );
				else root.setAttribute( "aria-disabled", wasAriaDisabled );
			}
		}
		void getComputedStyle( root ).color;
		for ( const [ scope, sheet ] of adoptedSheets ) {
			scope.adoptedStyleSheets = scope.adoptedStyleSheets.filter( ( adopted ) =>
				adopted !== sheet
			);
		}
		root.removeAttribute( forcingAttribute );
	}
};

const isHidden = ( element: Element ) =>
	element instanceof HTMLElement && getComputedStyle( element ).display === "none";

export const isHiddenBranch = ( element: Element ) =>
	isHidden( element )
	&& element.parentElement !== null
	&& getComputedStyle( element.parentElement ).display !== "none";

export const revealedBranchesOf = (
	root: Element,
	states: ComponentState[],
	forcedCss: ForcedCss
) => {
	const revealed = new Map<Element, string>();
	const hidden = [ ...root.querySelectorAll( "*" ) ].filter( isHidden );
	if ( hidden.length === 0 ) return revealed;
	for ( const state of states ) {
		withForcedState( root, state, forcedCss, () => {
			for ( const element of hidden ) {
				const display = getComputedStyle( element ).display;
				if ( display !== "none" && !revealed.has( element ) ) {
					revealed.set( element, display );
				}
			}
		} );
	}
	return revealed;
};

export const withRevealed = <Result>(
	root: Element,
	branches: ReadonlyMap<Element, string>,
	read: () => Result
): Result => {
	if ( branches.size === 0 ) return read();
	const restores = [ ...branches ].map( ( [ element, display ] ) =>
		overrideInlineStyle( element, { display } )
	);
	settleTransitionsWithin( root );
	try {
		return read();
	} finally {
		restores.forEach( ( restore ) => restore() );
	}
};

export type LiftedDisabled = { removedAttributes: string[]; restore: () => void };

const disablingFieldsetsOf = ( element: Element ) => {
	const fieldsets: Element[] = [];
	for (
		let current = element.parentElement?.closest( "fieldset[disabled]" );
		current;
		current = current.parentElement?.closest( "fieldset[disabled]" )
	) {
		fieldsets.push( current );
	}
	return fieldsets;
};

const notLifted: LiftedDisabled = { removedAttributes: [], restore: () => {} };

export const liftDisabledRoot = ( root: Element ): LiftedDisabled => {
	const canBeDisabled = "disabled" in root;
	const attribute = canBeDisabled ? "disabled" : "aria-disabled";
	const isDisabled = canBeDisabled
		? root.matches( ":disabled" )
		: root.getAttribute( attribute ) === "true";
	if ( !isDisabled ) return notLifted;
	const lifted = [ root, ...( canBeDisabled ? disablingFieldsetsOf( root ) : [] ) ]
		.filter( ( element ) => element.hasAttribute( attribute ) )
		.map( ( element ) => ( { element, value: element.getAttribute( attribute ) ?? "" } ) );
	lifted.forEach( ( { element } ) => element.removeAttribute( attribute ) );
	settleTransitionsWithin( root );
	let isRestored = false;
	return {
		removedAttributes: lifted.some( ( { element } ) => element === root ) ? [ attribute ] : [],
		restore: () => {
			if ( isRestored ) return;
			isRestored = true;
			lifted.forEach( ( { element, value } ) => element.setAttribute( attribute, value ) );
			settleTransitionsWithin( root );
		}
	};
};

export const enableWhileMeasuring = ( root: Element, elements: Element[] ) => {
	if ( elements.length === 0 ) return () => {};
	const values = elements.map( ( element ) => element.getAttribute( "disabled" ) ?? "" );
	elements.forEach( ( element ) => element.removeAttribute( "disabled" ) );
	settleTransitionsWithin( root );
	let isRestored = false;
	return () => {
		if ( isRestored ) return;
		isRestored = true;
		elements.forEach( ( element, index ) =>
			element.setAttribute( "disabled", values[index] ?? "" )
		);
		settleTransitionsWithin( root );
	};
};
