import assert from "node:assert/strict";
import { runTest } from "./harness.ts";

type Row = {
	name: string;
	depth: number;
	expanded: string | null;
	current: boolean;
	branch: string | null;
	more: boolean;
};

const rowsScript = `
	return [ ...document.querySelectorAll( "[aria-label='Tree'] .treeItem" ) ].map( ( row ) => ( {
		name: ( row.querySelector( ".treeName" ) ?? row ).textContent.trim(),
		depth: Number( row.dataset.depth ),
		expanded: row.getAttribute( "aria-expanded" ),
		current: row.getAttribute( "aria-current" ) === "true",
		branch: row.dataset.branch ?? null,
		more: row.classList.contains( "treeMore" )
	} ) );
`;

const rowScript = ( pattern: RegExp ) =>
	`[ ...document.querySelectorAll( "[aria-label='Tree'] .treeItem" ) ].find( ( row ) => ${pattern}.test( ( row.querySelector( ".treeName" ) ?? row ).textContent ) )`;

await runTest( "tree", async ( { settle, openStyleTools } ) => {
	const styleTools = await openStyleTools();
	await styleTools.view( "Inspect" );
	const rows = () => styleTools<Row[]>( rowsScript );
	const inspect = async ( selector: string, pattern: RegExp ) => {
		await styleTools(
			`chrome.devtools.inspectedWindow.eval( ${
				JSON.stringify( `inspect( document.querySelector( "${selector}" ) )` )
			} );`
		);
		await styleTools( `
			await waitFor( () => document.querySelector( "[aria-label='Tree'] .treeItem[aria-current='true']" )?.textContent.match( ${pattern} ), 5000 );
		` );
		await openStyleTools();
		await settle();
	};
	const indexOf = ( all: Row[], pattern: RegExp ) =>
		all.findIndex( ( row ) => pattern.test( row.name ) );

	await inspect( "#middle", /#middle/ );
	const selected = await rows();
	const middle = indexOf( selected, /#middle/ );
	assert.equal( selected[0]?.name, "body", "the tree starts at body" );
	assert.equal( selected[0]?.depth, 0 );
	assert.deepEqual(
		selected.slice( middle, middle + 4 ).map( ( row ) => [ row.name, row.depth ] ),
		[
			[ selected[middle]?.name, selected[middle]?.depth ],
			[ "p.one", ( selected[middle]?.depth ?? 0 ) + 1 ],
			[ "p.two", ( selected[middle]?.depth ?? 0 ) + 1 ],
			[ "section.outro", selected[middle]?.depth ]
		],
		"the selection's children sit right under it, before its next sibling"
	);
	assert.equal( selected[middle]?.current, true );
	assert.equal( selected[middle]?.branch, "chrome", "the selection carries the chrome branch" );
	assert.equal( selected[indexOf( selected, /^main/ )]?.expanded, "true", "ancestors are open" );
	assert.equal(
		selected[indexOf( selected, /^p\.two/ )]?.expanded,
		"false",
		"other rows are closed"
	);
	assert.equal(
		selected[indexOf( selected, /^p\.one/ )]?.expanded,
		null,
		"leaves have no toggle"
	);

	await styleTools( `${rowScript( /^ul\.long/ )}.querySelector( ".treeToggle" ).click();` );
	await styleTools(
		`await waitFor( () => document.querySelectorAll( "[aria-label='Tree'] .treeMore" ).length > 0 );`
	);
	const opened = await rows();
	assert.equal(
		opened.filter( ( row ) => /^li$/.test( row.name ) ).length,
		40,
		"a long list opens 40 rows at a time"
	);
	assert.equal( opened.find( ( row ) => row.more )?.name, "+60 more" );
	assert.equal(
		opened[indexOf( opened, /#middle/ )]?.current,
		true,
		"opening keeps the selection"
	);

	await styleTools( `document.querySelector( "[aria-label='Tree'] .treeMore" ).click();` );
	await styleTools( `
		await waitFor( () => document.querySelectorAll( "[aria-label='Tree'] .treeItem" ).length > 90 );
	` );
	const more = await rows();
	assert.equal( more.filter( ( row ) => /^li$/.test( row.name ) ).length, 80 );
	assert.equal( more.find( ( row ) => row.more )?.name, "+20 more" );

	await inspect( ".outro", /section\.outro/ );
	const after = await rows();
	assert.equal(
		after[indexOf( after, /^ul\.long/ )]?.expanded,
		"true",
		"a branch the user opened stays open when the selection changes"
	);
	assert.equal(
		after.filter( ( row ) => /^li$/.test( row.name ) ).length,
		80,
		"and keeps its loaded rows"
	);

	const scroller = await styleTools<{
		scrollWidth: number;
		clientWidth: number;
		clientHeight: number;
		rowHeight: number;
		currentInside: boolean;
	}>( `
		const scroller = document.querySelector( "[aria-label='Tree'] .treeScroll" );
		const current = scroller.querySelector( ".treeItem[aria-current='true']" );
		const outer = scroller.getBoundingClientRect();
		const inner = current.getBoundingClientRect();
		return {
			scrollWidth: scroller.scrollWidth,
			clientWidth: scroller.clientWidth,
			clientHeight: scroller.clientHeight,
			rowHeight: current.offsetHeight,
			currentInside: inner.top >= outer.top - 0.5 && inner.bottom <= outer.bottom + 0.5
		};
	` );
	assert.ok( scroller.scrollWidth <= scroller.clientWidth, "the tree never scrolls sideways" );
	assert.ok(
		scroller.clientHeight <= scroller.rowHeight * 12 + 1,
		`the tree window holds at most 12 rows (${scroller.clientHeight}px)`
	);
	assert.ok( scroller.currentInside, "the selection is scrolled into view" );

	await inspect( "#middle", /#middle/ );
	await styleTools( `${rowScript( /^main/ )}.querySelector( ".treeToggle" ).click();` );
	await settle();
	const collapsed = await rows();
	assert.equal( indexOf( collapsed, /^section/ ), -1, "collapsing an ancestor hides its rows" );
	assert.equal(
		collapsed[indexOf( collapsed, /^main/ )]?.branch,
		"chrome",
		"the closest visible ancestor carries the chrome branch"
	);

	const focusedAfter = ( key: string ) =>
		styleTools<string>( `
			const row = document.activeElement;
			row.dispatchEvent( new KeyboardEvent( "keydown", { key: ${
			JSON.stringify( key )
		}, bubbles: true } ) );
			await new Promise( ( resolve ) => setTimeout( resolve, 300 ) );
			return ( document.activeElement.querySelector( ".treeName" ) ?? document.activeElement ).textContent.trim();
		` );
	await styleTools( `${rowScript( /^main/ )}.focus();` );
	await focusedAfter( "ArrowRight" );
	assert.equal(
		( await rows() )[indexOf( await rows(), /^main/ )]?.expanded,
		"true",
		"Right opens a closed row"
	);
	assert.equal( await focusedAfter( "ArrowRight" ), "section.intro", "Right again enters it" );
	assert.match( await focusedAfter( "ArrowLeft" ), /^main/, "Left moves to the parent" );
	await focusedAfter( "ArrowDown" );
	await focusedAfter( "Enter" );
	await styleTools( `
		await waitFor( () => document.querySelector( "[aria-label='Tree'] .treeItem[aria-current='true']" )?.textContent.includes( "section.intro" ), 5000 );
	` );
}, "tree.html" );
