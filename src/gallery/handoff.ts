import type { LibraryEntry, LoadedEntry } from "../library/model";
import type { CaptureAnimation } from "../shared/capture/captureAnimations";
import { animationTitleOf } from "../shared/capture/captureAnimations";
import type { ComponentCapture } from "../shared/capture/components";
import { assetPath, captureVersionOf, stateCaptionOf } from "../shared/capture/components";
import type { Token } from "../shared/tokens/tokens";
import { groupOfToken, modeLabelOf, tokenGroupTitles } from "../shared/tokens/tokens";

export type HandoffOptions = { optimized: boolean; date: Date };

const longestBacktickRunOf = ( text: string ) =>
	Math.max( 0, ...[ ...text.matchAll( /`+/g ) ].map( ( [ run ] ) => run.length ) );

export const fencedOf = ( language: string, code: string ) => {
	const fence = "`".repeat( Math.max( 3, longestBacktickRunOf( code ) + 1 ) );
	return `${fence}${language}\n${code.replace( /\n+$/, "" )}\n${fence}`;
};

export const inlineCodeOf = ( text: string ) => {
	if ( text === "" ) return "";
	const ticks = "`".repeat( longestBacktickRunOf( text ) + 1 );
	const padding = text.startsWith( "`" ) || text.endsWith( "`" ) ? " " : "";
	return `${ticks}${padding}${text}${padding}${ticks}`;
};

export const tableCellOf = ( text: string ) =>
	text.replace( /\s*\n\s*/g, " " ).replaceAll( "|", "\\|" );

const tableOf = ( headers: string[], rows: string[][] ) =>
	[
		`| ${headers.join( " | " )} |`,
		`| ${headers.map( () => "---" ).join( " | " )} |`,
		...rows.map( ( row ) => `| ${row.map( tableCellOf ).join( " | " )} |` )
	]
		.join( "\n" );

const dayText = ( date: Date ) =>
	[ date.getFullYear(), date.getMonth() + 1, date.getDate() ]
		.map( ( part ) => String( part ).padStart( 2, "0" ) )
		.join( "-" );

const round = ( value: number ) => Math.round( value * 10 ) / 10;

const sizeText = ( { width, height }: { width: number; height: number } ) =>
	`${round( width )} × ${round( height )}`;

const byteText = ( bytes: number ) =>
	bytes < 1024 ? `${bytes} B` : `${Math.round( bytes / 1024 )} KB`;

const tokenRowOf = ( token: Token ) => [
	inlineCodeOf( token.name ),
	inlineCodeOf( token.resolved ),
	token.modes.map( ( mode ) => inlineCodeOf( `${modeLabelOf( mode )}: ${mode.value}` ) ).join(
		"<br>"
	)
];

const tokensSection = ( tokens: Token[] ) => {
	const shown = tokens.filter( ( token ) => token.hiddenBy === null );
	if ( shown.length === 0 ) return [];
	return [
		"## Tokens",
		...tokenGroupTitles.flatMap( ( title ) => {
			const inGroup = shown.filter( ( token ) => groupOfToken( token ) === title );
			return inGroup.length === 0 ? [] : [
				`### ${title}`,
				tableOf( [ "Variable", "Value", "Other modes" ], inGroup.map( tokenRowOf ) )
			];
		} )
	];
};

const anatomyText = ( { padding, gap, radius }: ComponentCapture["anatomy"] ) =>
	[
		`padding ${
			[ padding.top, padding.right, padding.bottom, padding.left ].map( round ).join( " " )
		}`,
		...( gap !== null ? [ `gap ${round( gap )}` ] : [] ),
		`radius ${round( radius )}`
	]
		.join( ", " );

const factsOf = ( capture: ComponentCapture ) => [
	`- Kind: ${capture.kind}`,
	`- Size: ${sizeText( capture.size )}`,
	`- States: ${
		capture.statesWithStyles.map( ( state ) => stateCaptionOf( capture, state ) ).join( ", " )
	}`,
	...( capture.variants.length > 0
		? [
			`- Variants: ${
				capture
					.variants
					.map( ( variant ) =>
						`${variant.name} (${
							inlineCodeOf( variant.modifier )
						}, ${variant.count} on the page)`
					)
					.join( ", " )
			}`
		]
		: [] ),
	`- Anatomy: ${anatomyText( capture.anatomy )}`,
	...( capture.tokensUsed.length > 0
		? [ `- Tokens: ${capture.tokensUsed.map( inlineCodeOf ).join( ", " )}` ]
		: [] ),
	...( capture.assets?.length
		? [
			`- Assets: ${
				capture
					.assets
					.map( ( asset ) =>
						`${inlineCodeOf( assetPath( asset.name ) )} (${asset.type}, ${
							byteText( asset.size )
						})`
					)
					.join( ", " )
			}`
		]
		: [] )
];

const animationOf = ( animation: CaptureAnimation ) => [
	`#### ${animationTitleOf( animation )}`,
	`Easing ${inlineCodeOf( animation.easing )} on ${inlineCodeOf( `.${animation.className}` )}`,
	fencedOf( "css", animation.keyframes )
];

const componentSection = (
	entry: LibraryEntry,
	component: ComponentCapture,
	optimized: boolean
) => {
	const capture = captureVersionOf( component, optimized );
	return [
		`### ${entry.name}`,
		factsOf( capture ).join( "\n" ),
		fencedOf( "html", capture.code.html ),
		fencedOf( "css", capture.code.css ),
		...( capture.code.js ? [ fencedOf( "js", capture.code.js ) ] : [] ),
		...capture.animations.flatMap( animationOf )
	];
};

const componentsSection = ( entries: LoadedEntry[], optimized: boolean ) => {
	const sections = entries.flatMap( ( { entry, content } ) =>
		content.component ? componentSection( entry, content.component, optimized ) : []
	);
	return sections.length === 0 ? [] : [ "## Components", ...sections ];
};

export const handoffOf = (
	site: string,
	entries: LoadedEntry[],
	{ optimized, date }: HandoffOptions
) => {
	const tokens = entries.find( ( { content } ) => content.tokens )?.content.tokens ?? [];
	const sourceUrl = entries[0]?.entry.sourceUrl ?? "";
	return `${
		[
			`# ${site}`,
			[
				...( sourceUrl ? [ `Source: ${sourceUrl}` ] : [] ),
				`Exported ${dayText( date )} with StyleTools`
			]
				.join( "  \n" ),
			...tokensSection( tokens ),
			...componentsSection( entries, optimized )
		]
			.join( "\n\n" )
	}\n`;
};
