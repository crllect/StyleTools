import { deleteRun, listRuns, listSites, readRunFile } from "../../library/archive";
import type { ProfileData, ProfileMeta } from "../../shared/profile";
import { comparisonOf, functionComparisonOf } from "../../shared/profile";
import { confirmingButton } from "../../ui/confirm";
import { createElement } from "../../ui/dom";

const app = document.getElementById( "app" ) ?? document.body;

const button = ( label: string, onClick: () => void ) => {
	const element = createElement( "button", {}, label );
	element.addEventListener( "click", onClick );
	return element;
};

const download = ( fileName: string, text: string ) => {
	const link = createElement( "a", {
		href: URL.createObjectURL( new Blob( [ text ], { type: "text/html" } ) ),
		download: fileName
	} );
	link.click();
	setTimeout( () => URL.revokeObjectURL( link.href ), 1000 );
};

const header = ( title: string, ...actions: HTMLElement[] ) =>
	createElement( "header", {}, createElement( "h1", {}, title ), ...actions );

const runLink = ( site: string, run: ProfileMeta ) =>
	createElement(
		"div",
		{ class: "run" },
		createElement(
			"a",
			{ href: `#run/${site}/${run.kind}/${run.id}` },
			new Date( run.createdAt ).toLocaleString()
		),
		createElement( "span", { class: "muted" }, run.label || run.title )
	);

const renderArchive = async () => {
	const sites = await listSites();
	const sections = await Promise.all( sites.map( async ( site ) => {
		const runs = await listRuns( site );
		const folder = ( kind: ProfileMeta["kind"], title: string ) => {
			const inFolder = runs.filter( ( run ) => run.kind === kind );
			return createElement(
				"div",
				{ class: "folder", "aria-label": `${site} ${title}` },
				createElement( "h3", {}, `${title} ${inFolder.length}` ),
				...inFolder.map( ( run ) => runLink( site, run ) )
			);
		};
		return createElement(
			"section",
			{ class: "site" },
			createElement( "h2", {}, site ),
			folder( "profile", "Profiles" ),
			folder( "rip", "Rips" )
		);
	} ) );
	app.replaceChildren(
		header( "Archive" ),
		createElement(
			"main",
			{},
			...( sections.length > 0
				? sections
				: [ createElement( "p", { class: "muted" }, "Nothing archived yet." ) ] )
		)
	);
};

const renderRun = async ( site: string, kind: ProfileMeta["kind"], id: string ) => {
	const html = await readRunFile( site, kind, id, "report.html" );
	if ( html === null ) {
		location.hash = "";
		return;
	}
	const frame = createElement( "iframe", { class: "reportFrame", sandbox: "", title: "Report" } );
	frame.srcdoc = html;
	const meta = JSON.parse( await readRunFile( site, kind, id, "meta.json" ) ?? "{}" ) as Partial<
		ProfileMeta
	>;
	app.replaceChildren(
		header(
			`${site} - ${id}`,
			button( "Back", () => location.hash = "" ),
			button( "Export", () => download( `${site}-${id}.html`, html ) ),
			confirmingButton( {
				label: "Delete",
				question: "Delete this run? This can't be undone.",
				yes: "Yes, delete",
				onConfirm: async () => {
					await deleteRun( site, kind, id );
					location.hash = "";
				}
			} )
		),
		frame
	);
};

type ComparisonRow = ReturnType<typeof comparisonOf>[number];

const comparisonRow = ( row: ComparisonRow ) =>
	createElement(
		"tr",
		{},
		createElement( "td", {}, row.label ),
		createElement( "td", {}, row.before ),
		createElement( "td", {}, row.after ),
		createElement( "td", {
			class: row.isWorse ? "worse" : row.isBetter ? "better" : ""
		}, row.delta )
	);

const renderCompare = async ( site: string, firstId: string, secondId: string ) => {
	const read = async ( id: string ) =>
		JSON.parse( await readRunFile( site, "profile", id, "profile.json" ) ?? "null" ) as
			| ProfileData
			| null;
	const [ first, second ] = await Promise.all( [ read( firstId ), read( secondId ) ] );
	if ( !first || !second ) {
		location.hash = "";
		return;
	}
	const [ before, after ] = first.createdAt <= second.createdAt
		? [ first, second ]
		: [ second, first ];
	const headingOf = ( profile: ProfileData ) =>
		`${new Date( profile.createdAt ).toLocaleString()}${
			profile.label ? ` - ${profile.label}` : ""
		}`;
	const comparisonTable = ( label: string, firstHeading: string, rows: ComparisonRow[] ) =>
		createElement(
			"table",
			{ "aria-label": label },
			createElement(
				"tr",
				{},
				createElement( "th", {}, firstHeading ),
				createElement( "th", {}, headingOf( before ) ),
				createElement( "th", {}, headingOf( after ) ),
				createElement( "th", {}, "Change" )
			),
			...rows.map( comparisonRow )
		);
	const functionRows = functionComparisonOf( before, after );
	app.replaceChildren(
		header( `${site} - compare`, button( "Back", () => location.hash = "" ) ),
		createElement(
			"main",
			{},
			comparisonTable( "Comparison", "Metric", comparisonOf( before, after ) ),
			...( functionRows.length > 0
				? [
					createElement( "h2", {}, "Time per function" ),
					comparisonTable( "Time per function", "Function", functionRows )
				]
				: [] )
		)
	);
};

const render = () => {
	const [ view, site = "", first = "", second = "", third = "" ] = location.hash.slice( 1 ).split(
		"/"
	);
	if ( view === "run" ) void renderRun( site, first === "rip" ? "rip" : "profile", second );
	else if ( view === "compare" ) void renderCompare( site, first, second || third );
	else void renderArchive();
};

window.addEventListener( "hashchange", render );
render();
