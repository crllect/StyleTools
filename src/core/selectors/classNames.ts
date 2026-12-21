const utilityPrefixes = [
	"flex",
	"grid",
	"block",
	"inline",
	"hidden",
	"contents",
	"table",
	"relative",
	"absolute",
	"fixed",
	"sticky",
	"static",
	"overflow",
	"p",
	"px",
	"py",
	"pt",
	"pr",
	"pb",
	"pl",
	"ps",
	"pe",
	"m",
	"mx",
	"my",
	"mt",
	"mr",
	"mb",
	"ml",
	"ms",
	"me",
	"w",
	"h",
	"min",
	"max",
	"size",
	"gap",
	"space",
	"text",
	"font",
	"leading",
	"tracking",
	"bg",
	"from",
	"via",
	"to",
	"border",
	"divide",
	"rounded",
	"shadow",
	"ring",
	"outline",
	"opacity",
	"z",
	"top",
	"left",
	"right",
	"bottom",
	"inset",
	"items",
	"justify",
	"content",
	"self",
	"place",
	"order",
	"col",
	"row",
	"basis",
	"grow",
	"shrink",
	"object",
	"cursor",
	"select",
	"pointer",
	"transition",
	"duration",
	"ease",
	"delay",
	"animate",
	"transform",
	"translate",
	"rotate",
	"scale",
	"skew",
	"origin",
	"backdrop",
	"blur",
	"filter",
	"fill",
	"stroke",
	"sr",
	"truncate",
	"whitespace",
	"break",
	"uppercase",
	"lowercase",
	"capitalize",
	"italic",
	"underline",
	"antialiased",
	"subpixel",
	"list",
	"align",
	"aspect",
	"container",
	"isolate",
	"visible",
	"invisible",
	"float",
	"clear",
	"box",
	"decoration",
	"indent",
	"line",
	"snap",
	"scroll",
	"touch",
	"resize",
	"appearance",
	"columns",
	"will",
	"mix",
	"drop",
	"brightness",
	"contrast",
	"grayscale",
	"invert",
	"saturate",
	"sepia",
	"hue",
	"accent",
	"caret",
	"tabular",
	"ordinal",
	"slashed",
	"lining",
	"oldstyle",
	"proportional",
	"normal",
	"not",
	"peer",
	"group",
	"dark",
	"sm",
	"md",
	"lg",
	"xl",
	"2xl",
	"hover",
	"focus",
	"active",
	"disabled",
	"first",
	"last",
	"odd",
	"even",
	"placeholder",
	"before",
	"after",
	"col-span",
	"row-span",
	"d",
	"pos",
	"fw",
	"fs",
	"lh",
	"ls",
	"ta",
	"va",
	"ws"
];

const utilityPattern = new RegExp(
	`^-?(?:${
		utilityPrefixes
			.map( ( prefix ) => prefix.replace( /[-]/g, "\\-" ) )
			.join( "|" )
	})(?:-|$)`
);

const noiseShare = 0.3;
const minElementsForNoise = 20;
const noiseCacheMs = 2000;
const maxReadableClasses = 2;

let noiseCache: { at: number; root: Node; noise: Set<string> } | null = null;

export const isUtilityClass = ( className: string ) =>
	/[[\]:/()!.%#@&~*>+,=]/.test( className )
	|| /^\d/.test( className )
	|| utilityPattern.test( className );

const noiseClassesIn = ( root: Document | ShadowRoot ) => {
	if ( noiseCache && noiseCache.root === root && Date.now() - noiseCache.at < noiseCacheMs ) {
		return noiseCache.noise;
	}
	const elements = root.querySelectorAll( "[class]" );
	const counts = new Map<string, number>();
	for ( const element of elements ) {
		for ( const className of element.classList ) {
			counts.set( className, ( counts.get( className ) ?? 0 ) + 1 );
		}
	}
	const total = root.querySelectorAll( "*" ).length;
	const noise = new Set(
		total < minElementsForNoise
			? []
			: [ ...counts ].filter( ( [ , count ] ) => count / total > noiseShare ).map(
				( [ className ] ) => className
			)
	);
	noiseCache = { at: Date.now(), root, noise };
	return noise;
};

export const readableClassesOf = ( element: Element ) => {
	const root = element.getRootNode();
	const noise = root instanceof Document || root instanceof ShadowRoot
		? noiseClassesIn( root )
		: new Set<string>();
	return [ ...element.classList ]
		.filter( ( className ) => !isUtilityClass( className ) && !noise.has( className ) )
		.slice( 0, maxReadableClasses );
};

const viteModuleClass = /^_?([a-zA-Z][\w-]*?)_[a-zA-Z\d]{5,}_\d+$/;
const webpackModuleClass = /^(?:[A-Za-z\d]+_)?([a-zA-Z][\w-]*?)__(?=[\w-]*[\dA-Z])[\w-]{5}$/;

export const withoutBuildHash = ( className: string ) =>
	viteModuleClass.exec( className )?.[1]
		?? webpackModuleClass.exec( className )?.[1]
		?? className;
