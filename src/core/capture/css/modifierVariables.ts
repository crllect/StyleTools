import type { StyleRule } from "../../../shared/capture/components";

export type ModifierMerge = {
	base: string;
	modifier: string;
	rules: StyleRule[];
	baseEntries: Map<string, string>;
	changedEntries: Map<string, string>;
};

type Variable = { name: string; keys: string[]; values: string[]; complementOf?: string };

type Plan = { group: ModifierMerge[]; own: Variable[]; byKey: Map<string, string> };

const percent = /^(-?[\d.]+)%$/;
const variableName = /--[\w-]+/g;
const complementTolerance = 0.05;

const propertyOf = ( declaration: string ) =>
	declaration.slice( 0, declaration.indexOf( ":" ) ).trim();

const valueOf = ( declaration: string ) =>
	declaration.slice( declaration.indexOf( ":" ) + 1 ).replace( /;\s*$/, "" ).trim();

const propertyOfKey = ( key: string ) => key.split( "|" )[1] ?? "";

const pseudoOfKey = ( key: string ) => key.split( "|" )[0] ?? "";

const partOf = ( className: string ) =>
	( className.split( "__" ).at( -1 ) ?? className ).replace( /-\d+$/, "" );

const isBaseOf = ( rule: StyleRule, base: string ) =>
	rule.className === base && rule.state === "default" && !rule.selfState;

const isComplement = ( values: string[], others: string[] ) =>
	values.every( ( value, index ) => {
		const own = percent.exec( value );
		const other = percent.exec( others[index] ?? "" );
		return own !== null && other !== null && Math
					.abs( Number( own[1] ) + Number( other[1] ) - 100 ) < complementTolerance;
	} );

const isValueOnly = ( merge: ModifierMerge ) =>
	[ ...merge.changedEntries.keys() ].every( ( key ) => merge.baseEntries.has( key ) );

const variablesOf = ( base: string, group: ModifierMerge[], takenNames: ReadonlySet<string> ) => {
	const usedNames = new Set( takenNames );
	const baseEntries = group[0]?.baseEntries ?? new Map<string, string>();
	const keys = [ ...new Set( group.flatMap( ( merge ) => [ ...merge.changedEntries.keys() ] ) ) ];
	const variables: Variable[] = [];
	for ( const key of keys ) {
		const values = [
			valueOf( baseEntries.get( key ) ?? "" ),
			...group.map( ( merge ) =>
				valueOf( merge.changedEntries.get( key ) ?? baseEntries.get( key ) ?? "" )
			)
		];
		const owners = variables.filter( ( variable ) => !variable.complementOf );
		const same = owners.find( ( variable ) =>
			variable.values.every( ( value, index ) => value === values[index] )
		);
		if ( same ) {
			same.keys.push( key );
			continue;
		}
		const complement = owners.find( ( variable ) => isComplement( values, variable.values ) );
		if ( complement ) {
			variables.push( { name: "", keys: [ key ], values, complementOf: complement.name } );
			continue;
		}
		const stem = `--${partOf( base )}-${propertyOfKey( key )}`;
		let name = stem;
		for ( let count = 2; usedNames.has( name ); count++ ) name = `${stem}-${count}`;
		usedNames.add( name );
		variables.push( { name, keys: [ key ], values } );
	}
	return variables;
};

const planOf = ( base: string, group: ModifierMerge[], takenNames: ReadonlySet<string> ): Plan => {
	const variables = variablesOf( base, group, takenNames );
	const byKey = new Map<string, string>();
	for ( const variable of variables ) {
		const reference = variable.complementOf
			? `calc(100% - var(${variable.complementOf}))`
			: `var(${variable.name})`;
		variable.keys.forEach( ( key ) =>
			byKey.set( key, `${propertyOfKey( key )}: ${reference};` )
		);
	}
	return { group, own: variables.filter( ( variable ) => !variable.complementOf ), byKey };
};

const landsIn = ( rules: StyleRule[], base: string, plan: Plan ) =>
	[ ...plan.byKey.keys() ].every( ( key ) =>
		rules.some( ( rule ) =>
			isBaseOf( rule, base )
			&& rule.pseudoElement === pseudoOfKey( key )
			&& rule.declarations.some( ( declaration ) =>
				propertyOf( declaration ) === propertyOfKey( key )
			)
		)
	);

const styleFor = ( plan: Plan, index: number ) =>
	plan
		.own
		.filter( ( variable ) => variable.values[index + 1] !== variable.values[0] )
		.map( ( variable ) => `${variable.name}: ${variable.values[index + 1]}` )
		.join( "; " );

const rewritten = ( rules: StyleRule[], base: string, plan: Plan ): StyleRule[] => {
	const declared = plan.own.map( ( variable ) => `${variable.name}: ${variable.values[0]};` );
	const withValues = rules.map( ( rule ) => {
		if ( !isBaseOf( rule, base ) ) return rule;
		const declarations = rule.declarations.map( ( declaration ) =>
			plan.byKey.get( `${rule.pseudoElement}|${propertyOf( declaration )}` ) ?? declaration
		);
		return {
			...rule,
			declarations: rule.pseudoElement === ""
				? [ ...declared, ...declarations ]
				: declarations
		};
	} );
	const hasMain = rules.some( ( rule ) => isBaseOf( rule, base ) && rule.pseudoElement === "" );
	return hasMain ? withValues : [
		...withValues,
		{ state: "default", className: base, pseudoElement: "", declarations: declared }
	];
};

export const withModifierVariables = ( rules: StyleRule[], merges: ModifierMerge[] ) => {
	const byBase = new Map<string, ModifierMerge[]>();
	merges.forEach( ( merge ) =>
		byBase.set( merge.base, [ ...byBase.get( merge.base ) ?? [], merge ] )
	);
	const takenNames = new Set(
		rules.flatMap( ( rule ) =>
			rule.declarations.flatMap( ( declaration ) => declaration.match( variableName ) ?? [] )
		)
	);
	const converted = new Set<string>();
	const styleOf = new Map<string, string>();
	let result = rules;
	for ( const [ base, group ] of byBase ) {
		if ( !group.every( isValueOnly ) ) continue;
		const plan = planOf( base, group, takenNames );
		if ( !landsIn( result, base, plan ) ) continue;
		result = rewritten( result, base, plan );
		group.forEach( ( merge, index ) => {
			converted.add( merge.modifier );
			const style = styleFor( plan, index );
			if ( style ) styleOf.set( merge.modifier, style );
		} );
	}
	return {
		rules: result.filter( ( rule ) => !converted.has( rule.className ) ),
		converted,
		styleOf
	};
};
