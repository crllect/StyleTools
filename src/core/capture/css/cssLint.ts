import type { ComponentCapture, StyleRule } from "../../../shared/capture/components";
import { cleanSelectorOf, layeredStatesOf, stateLabels } from "../../../shared/capture/components";

export type LintProblem = "invalid" | "overridden" | "redundant";

export type LintFinding = {
	problem: LintProblem;
	selector: string;
	declaration: string;
	detail: string;
	by?: string;
};

type Declaration = { text: string; property: string; value: string; important: boolean };

const importantFlag = /\s*!important\s*$/i;

const parse = ( text: string ): Declaration | null => {
	const colon = text.indexOf( ":" );
	if ( colon <= 0 ) return null;
	const property = text.slice( 0, colon ).trim().toLowerCase();
	const raw = text.slice( colon + 1 ).trim().replace( /;$/, "" ).trim();
	return {
		text: text.trim().replace( /;$/, "" ),
		property,
		value: raw.replace( importantFlag, "" ),
		important: importantFlag.test( raw )
	};
};

const isCustom = ( property: string ) => property.startsWith( "--" );

const isValid = ( { property, value }: Declaration ) =>
	isCustom( property ) || CSS.supports( property, value );

const scratch = document.createElement( "div" ).style;

const covers = ( later: Declaration, earlier: Declaration ) => {
	if ( later.property === earlier.property ) return true;
	if ( isCustom( later.property ) || isCustom( earlier.property ) ) return false;
	scratch.cssText = "";
	scratch.setProperty( later.property, later.value );
	return scratch.getPropertyValue( earlier.property ) !== "";
};

const declarationsOf = ( rule: { declarations: string[] } ) =>
	rule.declarations.map( parse ).filter( ( declaration ) => declaration !== null );

const lintWithinRule = ( selector: string, declarations: Declaration[] ): LintFinding[] =>
	declarations.flatMap( ( declaration, index ): LintFinding[] => {
		if ( !isValid( declaration ) ) {
			return [ {
				problem: "invalid",
				selector,
				declaration: declaration.text,
				detail: "isn't valid CSS"
			} ];
		}
		const later = declarations
			.slice( index + 1 )
			.find( ( candidate ) =>
				isValid( candidate )
				&& ( candidate.important || !declaration.important )
				&& covers( candidate, declaration )
			);
		if ( !later ) return [];
		if ( later.property === declaration.property && later.value === declaration.value ) {
			return [ {
				problem: "redundant",
				selector,
				declaration: declaration.text,
				detail: "is repeated"
			} ];
		}
		return [ {
			problem: "overridden",
			selector,
			declaration: declaration.text,
			detail: "is overridden by",
			by: later.text
		} ];
	} );

const finalValues = ( declarations: Declaration[] ) =>
	new Map( declarations.map( ( declaration ) => [ declaration.property, declaration.value ] ) );

type NamedBase = { name: string; values: Map<string, string> | undefined };

const repeatsOf = (
	selector: string,
	declarations: Declaration[],
	bases: NamedBase[]
): LintFinding[] =>
	declarations.flatMap( ( declaration ) => {
		const base = bases.find( ( { values } ) => values?.has( declaration.property ) );
		return base?.values?.get( declaration.property ) === declaration.value
			? [ {
				problem: "redundant" as const,
				selector,
				declaration: declaration.text,
				detail: `repeats ${base.name}`
			} ]
			: [];
	} );

const keyOf = ( { className, pseudoElement }: StyleRule ) => `${className}${pseudoElement}`;

const isPlainRule = ( rule: StyleRule ) => !rule.selfState;

export const lintCapture = ( capture: ComponentCapture ): LintFinding[] => {
	const valuesByState = new Map(
		capture
			.rules
			.filter( isPlainRule )
			.map( ( rule ) => [
				`${rule.state}|${keyOf( rule )}`,
				finalValues( declarationsOf( rule ) )
			] )
	);
	const defaultsOf = ( key: string ) => valuesByState.get( `default|${key}` );
	const basesOf = ( rule: StyleRule ): NamedBase[] => [
		...layeredStatesOf( rule.state )
			.slice( 0, -1 )
			.reverse()
			.map( ( layer ) => ( {
				name: stateLabels[layer],
				values: valuesByState.get( `${layer}|${keyOf( rule )}` )
			} ) ),
		{ name: "the default", values: defaultsOf( keyOf( rule ) ) }
	];
	const ruleFindings = capture.rules.flatMap( ( rule ) => {
		const selector = cleanSelectorOf( capture, rule );
		const declarations = declarationsOf( rule );
		return [
			...lintWithinRule( selector, declarations ),
			...( rule.state === "default" && isPlainRule( rule )
				? []
				: repeatsOf( selector, declarations, basesOf( rule ) ) )
		];
	} );
	const variantFindings = capture.variants.flatMap( ( variant ) => {
		const selector = `.${capture.className}.${variant.modifier}`;
		const declarations = declarationsOf( variant );
		return [
			...lintWithinRule( selector, declarations ),
			...repeatsOf( selector, declarations, [ {
				name: "the base",
				values: defaultsOf( capture.className )
			} ] ),
			...variant.parts.flatMap( ( part ) => {
				const partSelector = `${selector} .${part.className}`;
				const partDeclarations = declarationsOf( part );
				return [
					...lintWithinRule( partSelector, partDeclarations ),
					...repeatsOf( partSelector, partDeclarations, [ {
						name: "the base",
						values: defaultsOf( part.className )
					} ] )
				];
			} )
		];
	} );
	return [ ...ruleFindings, ...variantFindings ];
};
