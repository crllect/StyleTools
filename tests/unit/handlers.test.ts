import { describe, expect, test } from "bun:test";
import { handlersExpression, handlersFrom } from "../../src/pages/app/handlers";

const fakeButton = () => {
	const removed: string[] = [];
	const button = {
		localName: "button",
		classList: [ "menu", "toggle", "extra" ],
		removeAttribute: ( name: string ) => removed.push( name ),
		querySelectorAll: () => [],
		__reactProps$x1: {
			onClick: () => "react click",
			children: "Open"
		},
		__click: [ () => "svelte click" ]
	};
	return { button, removed };
};

describe("handlersExpression", () => {
	test("reads DOM listeners and framework handlers of the marked element and unmarks it", () => {
		const { button, removed } = fakeButton();
		const fakeDocument = {
			querySelector: ( selector: string ) =>
				selector === "[data-st-handlers=\"token-1\"]" ? button : null,
			querySelectorAll: () => []
		};
		const listeners = () => ( {
			click: [ { listener: () => "dom click" } ],
			keydown: [ { listener: () => "dom click" } ]
		} );
		const found = new Function(
			"document",
			"getEventListeners",
			`return ${handlersExpression( "token-1" )}`
		)( fakeDocument, listeners );
		const handlers = handlersFrom( found );
		expect( removed ).toEqual( [ "data-st-handlers" ] );
		expect( handlers.map( ( { framework, type } ) => `${framework} ${type}` ) ).toEqual( [
			"DOM click",
			"DOM keydown",
			"React click",
			"Svelte click"
		] );
		expect( handlers[0]?.element ).toBe( "button.menu.toggle" );
		expect( handlers[2]?.source ).toContain( "react click" );
	});

	test("finds nothing when the mark is gone", () => {
		const fakeDocument = { querySelector: () => null, querySelectorAll: () => [] };
		const found = new Function(
			"document",
			"getEventListeners",
			`return ${handlersExpression( "missing" )}`
		)( fakeDocument, () => ( {} ) );
		expect( handlersFrom( found ) ).toEqual( [] );
	});
});

describe("handlersFrom", () => {
	test("drops anything malformed", () => {
		expect(
			handlersFrom( [
				{ element: "a", type: "click", framework: "DOM", source: "() => 1" },
				{ element: "a", type: "click", framework: "jQuery", source: "() => 1" },
				{ element: "a", type: 4, framework: "DOM", source: "() => 1" },
				"nope"
			] )
		)
			.toEqual( [ { element: "a", type: "click", framework: "DOM", source: "() => 1" } ] );
		expect( handlersFrom( null ) ).toEqual( [] );
	});
});
