import type { HandlerSource } from "../../shared/capture/components";
import { handlerFrameworks } from "../../shared/capture/components";
import { handlersMarker } from "../../shared/frames/devtools";

declare const getEventListeners: (
	element: Element
) => Record<string, { listener: unknown }[]> | undefined;

const maxSourceLength = 4096;
const maxHandlers = 60;
const maxElements = 300;

const collectHandlers = ( marker: string, token: string, limits: number[] ) => {
	const [ sourceLimit = 0, handlerLimit = 0, elementLimit = 0 ] = limits;
	const scopes: ParentNode[] = [ document ];
	let found: Element | null = null;
	while ( scopes.length > 0 && !found ) {
		const scope = scopes.pop();
		if ( !scope ) break;
		found = scope.querySelector( `[${marker}="${token}"]` );
		if ( found ) break;
		scope.querySelectorAll( "*" ).forEach( ( element ) => {
			if ( element.shadowRoot ) scopes.push( element.shadowRoot );
		} );
	}
	if ( !found ) return [];
	found.removeAttribute( marker );
	const listenersOf = ( element: Element ) =>
		typeof getEventListeners === "function" ? getEventListeners( element ) : {};
	const results: { element: string; type: string; framework: string; source: string }[] = [];
	const seen = new Set<string>();
	const labelOf = ( element: Element ) =>
		[ element.localName, ...[ ...element.classList ].slice( 0, 2 ) ].join( "." );
	const add = ( element: Element, type: string, framework: string, handler: unknown ) => {
		if ( typeof handler !== "function" || results.length >= handlerLimit ) return;
		let source = "";
		try {
			source = Function.prototype.toString.call( handler ).slice( 0, sourceLimit );
		} catch {
			return;
		}
		const key = `${type}\n${source}`;
		if ( !source || seen.has( key ) ) return;
		seen.add( key );
		results.push( { element: labelOf( element ), type, framework, source } );
	};
	const eventName = ( name: string ) => name.replace( /^on/, "" ).toLowerCase();
	for ( const element of [ found, ...found.querySelectorAll( "*" ) ].slice( 0, elementLimit ) ) {
		for ( const [ type, entries ] of Object.entries( listenersOf( element ) ?? {} ) ) {
			entries.forEach( ( { listener } ) => add( element, type, "DOM", listener ) );
		}
		for ( const key of Object.keys( element ) ) {
			const value: unknown = Reflect.get( element, key );
			if ( key.startsWith( "__reactProps$" ) && value && typeof value === "object" ) {
				for ( const [ name, handler ] of Object.entries( value ) ) {
					if ( /^on[A-Z]/.test( name ) ) {
						add( element, eventName( name ), "React", handler );
					}
				}
			}
			if ( key === "_vei" && value && typeof value === "object" ) {
				for ( const [ name, invoker ] of Object.entries( value ) ) {
					const handler: unknown = invoker && typeof invoker === "function"
						? Reflect.get( invoker, "value" )
						: null;
					( Array.isArray( handler ) ? handler : [ handler ] ).forEach( ( each ) =>
						add( element, eventName( name ), "Vue", each )
					);
				}
			}
			if (
				/^__(click|input|change|keydown|keyup|pointer\w+|mouse\w+|focus\w*|blur|submit)$/
					.test( key )
			) {
				add( element, key.slice( 2 ), "Svelte", Array.isArray( value ) ? value[0] : value );
			}
		}
	}
	return results;
};

export const handlersExpression = ( token: string ) =>
	`(${collectHandlers.toString()})(${JSON.stringify( handlersMarker )}, ${
		JSON.stringify( token )
	}, ${JSON.stringify( [ maxSourceLength, maxHandlers, maxElements ] )})`;

const isShortText = ( value: unknown, limit: number ): value is string =>
	typeof value === "string" && value.length <= limit;

const isHandlerSource = ( value: unknown ): value is HandlerSource =>
	typeof value === "object"
	&& value !== null
	&& "element" in value
	&& isShortText( value.element, 200 )
	&& "type" in value
	&& isShortText( value.type, 100 )
	&& "framework" in value
	&& handlerFrameworks.some( ( framework ) => framework === value.framework )
	&& "source" in value
	&& isShortText( value.source, maxSourceLength );

export const handlersFrom = ( value: unknown ): HandlerSource[] =>
	Array.isArray( value ) ? value.filter( isHandlerSource ).slice( 0, maxHandlers ) : [];
