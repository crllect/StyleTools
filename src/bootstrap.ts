import { boxModelOf } from "./core/elements/boxModel";
import { frameLabelHere } from "./core/frames/frameLabels";
import { isFrameElement } from "./core/frames/frames";
import { allElements, deepElementFromPoint } from "./core/frames/shadowRoots";
import { deepSelectorFor, shortNameOf } from "./core/selectors/plainSelector";
import type { FrameHit, FrameHitAnswer } from "./shared/frames/frames";
import { frameAgentKey, frameAnnouncementKey, frameQuestionKey, parentOrigin } from "./shared/frames/frames";
import { isRecord } from "./shared/persistenceProtocol";
import type { AnyFrameRequest } from "./shared/protocol";
import { sendRequest } from "./shared/protocol";

const questionIntervalMs = 1000;

const parentOf = ( source: MessageEventSource ): unknown => Reflect.get( source, "parent" );

const startBootstrap = () => {
	const token = [ ...crypto.getRandomValues( new Uint32Array( 4 ) ) ]
		.map( ( part ) => part.toString( 36 ) )
		.join( "-" );
	const tokensByWindow = new WeakMap<object, string>();
	const lastAskedByWindow = new WeakMap<object, number>();
	const isTop = window === window.top;
	let scriptable = isTop;

	const askChild = ( child: Window, canRunScripts: boolean ) => {
		lastAskedByWindow.set( child, performance.now() );
		child.postMessage( { [frameQuestionKey]: canRunScripts }, "*" );
	};

	const askFrame = ( frame: Element ) => {
		if ( !isFrameElement( frame ) || !frame.contentWindow ) return;
		const sandbox = frame.getAttribute( "sandbox" );
		askChild(
			frame.contentWindow,
			scriptable && ( sandbox === null || sandbox.split( " " ).includes( "allow-scripts" ) )
		);
	};

	const askChildFrames = () => allElements().forEach( askFrame );

	const forgetFrame = ( frame: Element ) => {
		if ( !isFrameElement( frame ) || !frame.contentWindow ) return;
		tokensByWindow.delete( frame.contentWindow );
		askFrame( frame );
	};

	const tokenOfFrame = ( frame: Element ) => {
		if ( !isFrameElement( frame ) || !frame.contentWindow ) return null;
		const known = tokensByWindow.get( frame.contentWindow );
		if ( known ) return known;
		const lastAsked = lastAskedByWindow.get( frame.contentWindow ) ?? -Infinity;
		if ( performance.now() - lastAsked >= questionIntervalMs ) askFrame( frame );
		return null;
	};

	const join = async () => {
		const hasAgent = Reflect.has( window, frameAgentKey );
		if ( await sendRequest( { type: "frameJoin", hasAgent, token, scriptable } ) !== true ) {
			return;
		}
		window.parent.postMessage( { [frameAnnouncementKey]: token }, parentOrigin() );
		askChildFrames();
	};

	const describe = ( element: Element ): FrameHit => ( {
		token,
		tag: element.localName,
		label: shortNameOf( element ),
		selector: deepSelectorFor( element ),
		box: boxModelOf( element ),
		framePath: [ frameLabelHere( shortNameOf ) ]
	} );

	const hitAt = ( x: number, y: number ): FrameHitAnswer | null => {
		const element = deepElementFromPoint( null, x, y );
		if ( !element ) return null;
		const childToken = tokenOfFrame( element );
		if ( childToken && isFrameElement( element ) ) {
			const rect = element.getBoundingClientRect();
			const style = getComputedStyle( element );
			const scale = {
				x: element.offsetWidth ? rect.width / element.offsetWidth : 1,
				y: element.offsetHeight ? rect.height / element.offsetHeight : 1
			};
			return {
				kind: "frame",
				token: childToken,
				offset: {
					x: rect.left
						+ ( parseFloat( style.borderLeftWidth ) + parseFloat( style.paddingLeft ) )
							* scale.x,
					y: rect.top
						+ ( parseFloat( style.borderTopWidth ) + parseFloat( style.paddingTop ) )
							* scale.y
				},
				scale,
				element: describe( element )
			};
		}
		return { kind: "element", hit: describe( element ) };
	};

	window.addEventListener( "message", ( event ) => {
		const data: unknown = event.data;
		if ( !event.isTrusted || !isRecord( data ) ) return;
		const announced = data[frameAnnouncementKey];
		const source = event.source;
		if ( typeof announced === "string" && source && parentOf( source ) === window ) {
			tokensByWindow.set( source, announced );
		}
		const asked = data[frameQuestionKey];
		if ( !isTop && source === window.parent && typeof asked === "boolean" ) {
			scriptable = asked;
			void join();
		}
	} );

	chrome.runtime.onMessage.addListener( ( request: AnyFrameRequest, _sender, sendResponse ) => {
		if ( request.type !== "frame:hitTest" || request.token !== token ) return false;
		sendResponse( hitAt( request.x, request.y ) );
		return false;
	} );

	window.styleToolsBootstrap = { token, tokenOfFrame, askFrame, askChildFrames, forgetFrame };
	if ( isTop ) {
		void sendRequest( {
			type: "topFrameLoaded",
			documentStartTime: performance.timeOrigin
		} );
	} else void join();
};

if ( !window.styleToolsBootstrap ) startBootstrap();
