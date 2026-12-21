import { describe, expect, test } from "bun:test";
import type { InteractionModel } from "../../src/core/capture/interaction/interactionScript";
import { transitionsOf, writeInteractionScript } from "../../src/core/capture/interaction/interactionScript";

describe("transitionsOf", () => {
	test("a trigger that brings back the first state becomes a toggle", () => {
		const transitions = transitionsOf( [
			{ trigger: "click|1|", to: 1 },
			{ trigger: "click|1|", to: 0 },
			{ trigger: "click|1|", to: 1 }
		], 2 );
		expect( transitions.get( "click|1|" ) ).toEqual( { next: [ 1, 0 ], fallback: 1 } );
	});

	test("tabs remember where each trigger leads", () => {
		const transitions = transitionsOf( [
			{ trigger: "click|2|", to: 1 },
			{ trigger: "click|3|", to: 2 },
			{ trigger: "click|1|", to: 0 }
		], 3 );
		expect( transitions.get( "click|2|" ) ).toEqual( { next: [ 1, -1, -1 ], fallback: 1 } );
		expect( transitions.get( "click|3|" ) ).toEqual( { next: [ -1, 2, -1 ], fallback: 2 } );
		expect( transitions.get( "click|1|" ) ).toEqual( { next: [ -1, -1, 0 ], fallback: 0 } );
	});

	test("a trigger that changed nothing is left out", () => {
		expect( transitionsOf( [ { trigger: "click|1|", to: 0 } ], 1 ).size ).toBe( 0 );
	});
});

type FakeNode = {
	attributes: Map<string, string>;
	textContent: string;
	children: FakeNode[];
	parentNode: FakeNode | null;
	isConnected: boolean;
	listeners: Map<string, ( event: unknown ) => void>;
	setAttribute: ( name: string, value: string ) => void;
	removeAttribute: ( name: string ) => void;
	getAttribute: ( name: string ) => string | null;
	contains: ( other: FakeNode ) => boolean;
	closest: () => null;
	addEventListener: ( type: string, listener: ( event: unknown ) => void ) => void;
	querySelector: ( selector: string ) => FakeNode | null;
	replaceWith: ( other: FakeNode ) => void;
	insertBefore: ( node: FakeNode, before: FakeNode | null ) => void;
};

const fakeNode = ( selectors: Map<string, FakeNode> = new Map() ): FakeNode => {
	const node: FakeNode = {
		attributes: new Map(),
		textContent: "",
		children: [],
		parentNode: null,
		isConnected: true,
		listeners: new Map(),
		setAttribute: ( name, value ) => node.attributes.set( name, value ),
		removeAttribute: ( name ) => node.attributes.delete( name ),
		getAttribute: ( name ) => node.attributes.get( name ) ?? null,
		contains: ( other ) => {
			for ( let current: FakeNode | null = other; current; current = current.parentNode ) {
				if ( current === node ) return true;
			}
			return false;
		},
		closest: () => null,
		addEventListener: ( type, listener ) => node.listeners.set( type, listener ),
		querySelector: ( selector ) => selectors.get( selector ) ?? null,
		replaceWith: ( other ) => {
			const parent = node.parentNode;
			if ( !parent ) return;
			parent.children = parent.children.map( (
				child
			) => ( child === node ? other : child ) );
			other.parentNode = parent;
			other.isConnected = true;
			node.parentNode = null;
			node.isConnected = false;
		},
		insertBefore: ( child, before ) => {
			const index = before ? node.children.indexOf( before ) : -1;
			if ( index === -1 ) node.children.push( child );
			else node.children.splice( index, 0, child );
			child.parentNode = node;
			child.isConnected = node.isConnected;
		}
	};
	return node;
};

const append = ( parent: FakeNode, child: FakeNode ) => parent.insertBefore( child, null );

const run = ( script: string, root: FakeNode ) =>
	new Function( "document", script )( {
		querySelectorAll: () => [ root ],
		createComment: () => {
			const comment = fakeNode();
			comment.isConnected = false;
			return comment;
		},
		createElement: () => ( { innerHTML: "", content: { firstElementChild: null } } )
	} );

describe("writeInteractionScript", () => {
	const toggleModel = (): InteractionModel => ( {
		rootSelector: ".menu",
		templates: [],
		parts: [
			{ from: "root", selector: ":scope" },
			{ from: "root", selector: ".menu__button" },
			{ from: "root", selector: ".menu__list" },
			{ from: "root", selector: ".menu__label" }
		],
		placements: [],
		optional: [ 2 ],
		states: [
			{
				attributes: [ [ 1, "aria-expanded", "false" ] ],
				texts: [ [ 3, "Open" ] ],
				checked: [],
				values: [],
				shown: []
			},
			{
				attributes: [ [ 1, "aria-expanded", "true" ] ],
				texts: [ [ 3, "Close" ] ],
				checked: [],
				values: [],
				shown: [ 2 ]
			}
		],
		triggers: [ { type: "click", part: 1, key: null, next: [ 1, 0 ], fallback: 1 } ]
	} );

	test("writes nothing without a trigger", () => {
		expect( writeInteractionScript( { ...toggleModel(), triggers: [] } ) ).toBe( "" );
	});

	test("the written toggle opens and closes the menu", () => {
		const script = writeInteractionScript( toggleModel() );
		expect( script ).not.toContain( "function" );
		const selectors = new Map<string, FakeNode>();
		const root = fakeNode( selectors );
		const button = fakeNode();
		const label = fakeNode();
		const list = fakeNode();
		append( root, button );
		append( button, label );
		append( root, list );
		selectors.set( ".menu__button", button );
		selectors.set( ".menu__list", list );
		selectors.set( ".menu__label", label );
		run( script, root );
		expect( root.getAttribute( "data-step" ) ).toBe( "0" );
		expect( list.isConnected ).toBe( false );
		const click = () =>
			root.listeners.get( "click" )?.( { target: label, preventDefault: () => {} } );
		click();
		expect( root.getAttribute( "data-step" ) ).toBe( "1" );
		expect( button.getAttribute( "aria-expanded" ) ).toBe( "true" );
		expect( label.textContent ).toBe( "Close" );
		expect( list.isConnected ).toBe( true );
		click();
		expect( button.getAttribute( "aria-expanded" ) ).toBe( "false" );
		expect( label.textContent ).toBe( "Open" );
		expect( list.isConnected ).toBe( false );
	});

	test("a step only changes the parts it touched", () => {
		const model: InteractionModel = {
			rootSelector: ".calendars",
			templates: [],
			parts: [
				{ from: "root", selector: ":scope" },
				{ from: "root", selector: ".day-a" },
				{ from: "root", selector: ".day-b" },
				{ from: "root", selector: ".extra" }
			],
			placements: [],
			optional: [ 3 ],
			states: [
				{
					attributes: [],
					texts: [],
					checked: [],
					values: [],
					shown: [],
					hidden: [],
					styled: []
				},
				{
					attributes: [ [ 1, "aria-selected", "true" ] ],
					texts: [],
					checked: [],
					values: [],
					shown: [],
					hidden: [ 3 ],
					styled: [ 1 ]
				},
				{
					attributes: [ [ 2, "aria-selected", "true" ] ],
					texts: [],
					checked: [],
					values: [],
					shown: [],
					hidden: [],
					styled: [ 2 ]
				}
			],
			triggers: [
				{ type: "click", part: 1, key: null, next: [ 1, -1, -1 ], fallback: 1 },
				{ type: "click", part: 2, key: null, next: [ -1, 2, -1 ], fallback: 2 }
			]
		};
		const selectors = new Map<string, FakeNode>();
		const root = fakeNode( selectors );
		const dayA = fakeNode();
		const dayB = fakeNode();
		const extra = fakeNode();
		append( root, dayA );
		append( root, dayB );
		append( root, extra );
		selectors.set( ".day-a", dayA );
		selectors.set( ".day-b", dayB );
		selectors.set( ".extra", extra );
		run( writeInteractionScript( model ), root );
		const click = ( target: FakeNode ) =>
			root.listeners.get( "click" )?.( { target, preventDefault: () => {} } );
		expect( extra.isConnected ).toBe( true );
		click( dayA );
		expect( dayA.getAttribute( "aria-selected" ) ).toBe( "true" );
		expect( dayA.getAttribute( "data-step" ) ).toBe( "1" );
		expect( dayB.getAttribute( "data-step" ) ).toBe( null );
		expect( extra.isConnected ).toBe( false );
		click( dayB );
		expect( dayA.getAttribute( "aria-selected" ) ).toBe( "true" );
		expect( dayA.getAttribute( "data-step" ) ).toBe( "1" );
		expect( dayB.getAttribute( "aria-selected" ) ).toBe( "true" );
		expect( dayB.getAttribute( "data-step" ) ).toBe( "2" );
		expect( extra.isConnected ).toBe( false );
	});
});
