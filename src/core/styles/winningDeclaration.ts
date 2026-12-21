import { createRuleIndex } from "../selectors/ruleIndex";
import { splitSelectorList } from "../selectors/selectorParsing";
import type { Specificity } from "../selectors/specificity";
import { compareSpecificity, matchedSpecificity, specificityOf } from "../selectors/specificity";
import { splitAtTopLevel } from "./cssText";
import type { WalkedRule } from "./styleSheets";
import { styleOf } from "./styleSheets";

export type CascadeDeclaration = { property: string; value: string; isImportant: boolean };

export type WinningDeclaration = {
	property: string;
	value: string;
	selector: string;
	source: string;
	element: Element;
};

type CascadeRule = {
	style: CSSStyleDeclaration;
	selector: string;
	root: Document | ShadowRoot;
	conditions: string[];
	layerRank: number;
	order: number;
	source: string;
};

type Candidate = CascadeDeclaration & {
	selector: string;
	source: string;
	specificity: Specificity;
	layerRank: number;
	order: number;
	isAttached: boolean;
	isInner: boolean;
};

const unlayered = Number.POSITIVE_INFINITY;
const importantFlag = /\s*!\s*important\s*$/i;
const hostSelector = /^:host(?:\((.*)\))?$/;
const attachedSource = "style attribute";

export const declarationsOfCss = ( cssText: string ): CascadeDeclaration[] =>
	splitAtTopLevel( cssText, ( character ) => character === ";" ).parts.flatMap( ( part ) => {
		const colon = part.indexOf( ":" );
		if ( colon === -1 ) return [];
		const property = part.slice( 0, colon ).trim();
		const raw = part.slice( colon + 1 ).trim();
		const isImportant = importantFlag.test( raw );
		return property
			? [ { property, value: raw.replace( importantFlag, "" ).trim(), isImportant } ]
			: [];
	} );

const fileNameOf = ( url: string ) => {
	try {
		const { pathname } = new URL( url );
		return decodeURIComponent( pathname.split( "/" ).filter( Boolean ).at( -1 ) ?? url );
	} catch {
		return url;
	}
};

const sourceOf = ( { rule, baseUrl }: WalkedRule ) => {
	const sheet = rule.parentStyleSheet;
	if ( sheet?.href ) return fileNameOf( sheet.href );
	if ( sheet?.ownerNode ) return "<style>";
	return baseUrl === document.baseURI ? "adopted sheet" : fileNameOf( baseUrl );
};

const layerNameOf = ( context: string[] ) => {
	const names = context.filter( ( prelude ) => prelude.startsWith( "@layer" ) ).map( (
		prelude
	) => prelude.slice( "@layer".length ).trim() );
	return names.length === 0 ? null : names.join( "." );
};

const conditionsOf = ( context: string[] ) =>
	context.filter( ( prelude ) =>
		prelude.startsWith( "@media" ) || prelude.startsWith( "@supports" )
	);

const mediaLists = new Map<string, MediaQueryList>();

const isConditionTrue = ( condition: string ) => {
	if ( condition.startsWith( "@media" ) ) {
		const query = condition.slice( "@media".length ).trim();
		const list = mediaLists.get( query ) ?? matchMedia( query );
		mediaLists.set( query, list );
		return list.matches;
	}
	try {
		return CSS.supports( condition.slice( "@supports".length ).trim() );
	} catch {
		return true;
	}
};

const declaresVariables = ( cssText: string ) => cssText.includes( "--" );

const layerRanksOf = ( rules: WalkedRule[] ) => {
	const ranks = new Map<string, number>();
	const register = ( name: string ) => {
		if ( !ranks.has( name ) ) ranks.set( name, ranks.size );
	};
	for ( const { rule, context } of rules ) {
		const parent = layerNameOf( context );
		if ( rule instanceof CSSLayerStatementRule ) {
			rule.nameList.forEach( ( name ) => register( parent ? `${parent}.${name}` : name ) );
		} else if ( parent ) register( parent );
	}
	return ranks;
};

const cascadeRulesOf = ( rules: WalkedRule[] ): CascadeRule[] => {
	const layerRanks = layerRanksOf( rules );
	return rules.flatMap( ( walked, order ) => {
		const style = styleOf( walked.rule );
		if ( !style || walked.selector === null || !declaresVariables( style.cssText ) ) return [];
		const layer = layerNameOf( walked.context );
		return [ {
			style,
			selector: walked.selector,
			root: walked.root,
			conditions: conditionsOf( walked.context ),
			layerRank: layer === null ? unlayered : layerRanks.get( layer ) ?? unlayered,
			order,
			source: sourceOf( walked )
		} ];
	} );
};

const hostSpecificity = ( element: Element, selectorList: string ) => {
	let highest: Specificity | null = null;
	for ( const selector of splitSelectorList( selectorList ) ) {
		const host = hostSelector.exec( selector );
		if ( !host ) continue;
		const [ , inner ] = host;
		try {
			if ( inner && !element.matches( inner ) ) continue;
		} catch {
			continue;
		}
		const specificity = specificityOf( selector );
		if ( !highest || compareSpecificity( specificity, highest ) > 0 ) highest = specificity;
	}
	return highest;
};

const beats = ( challenger: Candidate, holder: Candidate ) => {
	if ( challenger.isImportant !== holder.isImportant ) return challenger.isImportant;
	const important = challenger.isImportant;
	if ( challenger.isInner !== holder.isInner ) {
		return important ? challenger.isInner : !challenger.isInner;
	}
	if ( challenger.isAttached !== holder.isAttached ) return challenger.isAttached;
	if ( challenger.layerRank !== holder.layerRank ) {
		return important
			? challenger.layerRank < holder.layerRank
			: challenger.layerRank > holder.layerRank;
	}
	const bySpecificity = compareSpecificity( challenger.specificity, holder.specificity );
	if ( bySpecificity !== 0 ) return bySpecificity > 0;
	return challenger.order >= holder.order;
};

const describedSource = ( { source, conditions }: { source: string; conditions: string[] } ) =>
	[ source, ...conditions ].join( " " );

const inheritanceParentOf = ( element: Element ) => {
	if ( element.assignedSlot ) return element.assignedSlot;
	if ( element.parentElement ) return element.parentElement;
	const root = element.getRootNode();
	return root instanceof ShadowRoot ? root.host : null;
};

const memoizedForThisTask = <Value>( compute: ( element: Element ) => Value ) => {
	let memo: Map<Element, Value> | null = null;
	return ( element: Element ) => {
		if ( !memo ) {
			memo = new Map();
			queueMicrotask( () => memo = null );
		}
		const known = memo.get( element );
		if ( known !== undefined ) return known;
		const computed = compute( element );
		memo.set( element, computed );
		return computed;
	};
};

export type Cascade = ReturnType<typeof createCascade>;

export const createCascade = ( rules: WalkedRule[] ) => {
	const cascadeRules = cascadeRulesOf( rules );
	const candidatesFor = createRuleIndex( cascadeRules, ( { selector } ) => selector );

	const matchedRulesOf = ( element: Element ) => {
		const root = element.getRootNode();
		return candidatesFor( element ).flatMap( ( rule ) => {
			const isInner = rule.root instanceof ShadowRoot && rule.root.host === element;
			if ( rule.root !== root && !isInner ) return [];
			const specificity = isInner
				? hostSpecificity( element, rule.selector )
				: matchedSpecificity( element, rule.selector );
			return specificity ? [ { rule, specificity, isInner } ] : [];
		} );
	};

	const attachedOf = ( element: Element ): Candidate[] => {
		const cssText = element instanceof HTMLElement || element instanceof SVGElement
			? element.style.cssText
			: "";
		return declarationsOfCss( cssText ).map( ( declaration, order ) => ( {
			...declaration,
			selector: "",
			source: attachedSource,
			specificity: [ 0, 0, 0 ],
			layerRank: unlayered,
			order,
			isAttached: true,
			isInner: false
		} ) );
	};

	const parsed = new Map<CascadeRule, CascadeDeclaration[]>();
	const declarationsOf = ( rule: CascadeRule ) => {
		const known = parsed.get( rule );
		if ( known ) return known;
		const declarations = declarationsOfCss( rule.style.cssText );
		parsed.set( rule, declarations );
		return declarations;
	};

	const candidatesOn = memoizedForThisTask( ( element: Element ): Candidate[] => [
		...matchedRulesOf( element ).flatMap( ( { rule, specificity, isInner } ) =>
			rule.conditions.every( isConditionTrue )
				? declarationsOf( rule ).map( ( declaration ) => ( {
					...declaration,
					selector: rule.selector,
					source: describedSource( rule ),
					specificity,
					layerRank: rule.layerRank,
					order: rule.order,
					isAttached: false,
					isInner
				} ) )
				: []
		),
		...attachedOf( element )
	] );

	const winnerOn = (
		element: Element,
		wants: ( property: string ) => boolean
	): WinningDeclaration | null => {
		const winner = candidatesOn( element ).reduce<Candidate | null>(
			( holder, candidate ) =>
				wants( candidate.property ) && ( !holder || beats( candidate, holder ) )
					? candidate
					: holder,
			null
		);
		return winner
			? {
				property: winner.property,
				value: winner.value,
				selector: winner.selector,
				source: winner.source,
				element
			}
			: null;
	};

	const inheritedWinner = (
		element: Element,
		wants: ( property: string ) => boolean
	): WinningDeclaration | null => {
		for (
			let current: Element | null = element;
			current;
			current = inheritanceParentOf( current )
		) {
			const winner = winnerOn( current, wants );
			if ( winner ) return winner;
		}
		return null;
	};

	const declarationFor = ( element: Element, name: string ) =>
		inheritedWinner( element, ( property ) => property === name );

	const declarationsOn = ( element: Element ): CascadeDeclaration[] =>
		candidatesOn( element ).map( ( { property, value, isImportant } ) => ( {
			property,
			value,
			isImportant
		} ) );

	return { winnerOn, inheritedWinner, declarationFor, declarationsOn };
};
