import type { Framework } from "../../shared/tokens/tokens";

export type DeclaredName = { name: string; selector: string; context: string[] };

export type FrameworkSignals = { declared: DeclaredName[]; registeredProperties: string[] };

const shadcnNames = [
	"--background",
	"--foreground",
	"--primary",
	"--primary-foreground",
	"--secondary",
	"--muted",
	"--accent",
	"--destructive",
	"--border",
	"--ring",
	"--radius"
];
const minimumShadcnNames = 5;

const openPropsHues = [
	"gray",
	"stone",
	"red",
	"pink",
	"purple",
	"violet",
	"indigo",
	"blue",
	"cyan",
	"teal",
	"green",
	"lime",
	"yellow",
	"orange",
	"choco",
	"brown",
	"sand",
	"camo",
	"jungle",
	"grape"
];

export const radixHues = [
	"gray",
	"mauve",
	"slate",
	"sage",
	"olive",
	"sand",
	"tomato",
	"red",
	"ruby",
	"crimson",
	"pink",
	"plum",
	"purple",
	"violet",
	"iris",
	"indigo",
	"blue",
	"cyan",
	"teal",
	"jade",
	"green",
	"grass",
	"bronze",
	"gold",
	"brown",
	"orange",
	"amber",
	"yellow",
	"lime",
	"mint",
	"sky"
];

const openPropsColor = new RegExp( `^--(${openPropsHues.join( "|" )})-(\\d|1[0-2])$` );
const radixColor = new RegExp( `^--(${radixHues.join( "|" )})-(a?)(\\d{1,2})$` );

const openPropsFamilies = [
	/^--size-(\d+|fluid-\d+|content-\d+|header-\d+|relative-\d+)$/,
	/^--font-size-(\d+|fluid-\d+)$/,
	/^--font-weight-\d$/,
	/^--font-lineheight-\d+$/,
	/^--font-letterspacing-\d+$/,
	/^--radius-(\d+|blob-\d+|conditional-\d+|round)$/,
	/^--ease-((elastic-|bounce-)?(in-out-|in-|out-)|squish-|spring-|step-)?\d+$/,
	/^--shadow-\d$/,
	/^--inner-shadow-\d$/,
	/^--border-size-\d$/,
	/^--gradient-\d+$/,
	openPropsColor,
	/^--animation-/,
	/^--layer-/
];
const minimumOpenPropsFamilies = 4;
const minimumRadixSteps = 10;
const maxRadixStep = 12;

const isTailwindV4 = (
	{ declared, registeredProperties }: FrameworkSignals,
	hasPrefix: ( prefix: string ) => boolean
) => registeredProperties.some( ( name ) => name.startsWith( "--tw-" ) )
	|| ( declared.some( ( { context } ) => context.includes( "@layer theme" ) )
		&& hasPrefix( "--color-" ) );

const isTailwindV3 = ( { declared }: FrameworkSignals ) =>
	declared.some( ( { name, selector } ) =>
		name.startsWith( "--tw-" ) && selector.startsWith( "*" )
	);

const isOpenProps = ( names: Set<string> ) =>
	openPropsFamilies
		.filter( ( family ) => [ ...names ].some( ( name ) => family.test( name ) ) )
		.length >= minimumOpenPropsFamilies;

const radixScaleOf = ( name: string ) => {
	const match = radixColor.exec( name );
	if ( !match ) return null;
	const [ , hue = "", alpha = "", step = "" ] = match;
	return { hue, isAlpha: alpha === "a", step: Number( step ) };
};

const isRadix = ( names: Set<string> ) => {
	const stepsByHue = new Map<string, Set<number>>();
	for ( const name of names ) {
		const scale = radixScaleOf( name );
		if ( !scale ) continue;
		if ( scale.isAlpha && scale.step >= 1 && scale.step <= maxRadixStep ) return true;
		if ( scale.isAlpha ) continue;
		stepsByHue.set(
			scale.hue,
			new Set( [ ...stepsByHue.get( scale.hue ) ?? [], scale.step ] )
		);
	}
	return [ ...stepsByHue.values() ].some( ( steps ) =>
		!steps.has( 0 )
		&& [ ...steps ].filter( ( step ) => step >= 1 && step <= maxRadixStep ).length
			>= minimumRadixSteps
	);
};

export const detectFrameworks = ( signals: FrameworkSignals ): Framework[] => {
	const names = new Set( signals.declared.map( ( { name } ) => name ) );
	const hasPrefix = ( prefix: string ) =>
		[ ...names ].some( ( name ) => name.startsWith( prefix ) );
	const tailwindV4 = isTailwindV4( signals, hasPrefix );
	const found: [ Framework, boolean ][] = [
		[ "Tailwind v4", tailwindV4 ],
		[ "Tailwind v3", !tailwindV4 && isTailwindV3( signals ) ],
		[ "Bootstrap", hasPrefix( "--bs-" ) ],
		[
			"shadcn",
			shadcnNames.filter( ( name ) => names.has( name ) ).length >= minimumShadcnNames
		],
		[ "MUI", hasPrefix( "--mui-" ) ],
		[ "Open Props", isOpenProps( names ) ],
		[ "Radix Colors", isRadix( names ) ]
	];
	return found.flatMap( ( [ framework, isFound ] ) => ( isFound ? [ framework ] : [] ) );
};

const themeScopePart =
	/^(:root|:host|html|body)(\[[^\]]+\])?$|^\[data-[\w-]*theme[^\]]*\]$|^(:root)?\.(dark|light)$/;

const isThemeScope = ( selector: string ) =>
	selector.split( "," ).every( ( part ) => themeScopePart.test( part.trim() ) );

export const hiddenByFor = ( frameworks: Framework[] ) =>
(
	{ name, selector }: { name: string; selector: string }
) => {
	if ( name.startsWith( "--tw-" ) ) return "Tailwind";
	if ( frameworks.includes( "Tailwind v4" ) && name.startsWith( "--default-" ) ) {
		return "Tailwind";
	}
	if ( name.startsWith( "--bs-" ) && ( name.endsWith( "-rgb" ) || !isThemeScope( selector ) ) ) {
		return "Bootstrap";
	}
	if ( name.startsWith( "--radix-" ) ) return "Radix";
	if ( frameworks.includes( "Open Props" ) && name.includes( "-@" ) ) return "Open Props";
	return null;
};

export const scalePathOf = ( name: string, frameworks: Framework[] ) => {
	if ( frameworks.includes( "Open Props" ) ) {
		const [ , hue, step ] = openPropsColor.exec( name ) ?? [];
		if ( hue && step ) return [ "color", hue, step ];
	}
	if ( frameworks.includes( "Radix Colors" ) ) {
		const scale = radixScaleOf( name );
		if ( scale && scale.step >= 1 && scale.step <= maxRadixStep ) {
			return [ "color", scale.hue, `${scale.isAlpha ? "a" : ""}${scale.step}` ];
		}
	}
	return null;
};
