import { parentAcrossShadows } from "../frames/shadowRoots";
import type { Point, Rect } from "../overlay/geometry";
import { markOwnSheet } from "../styles/ownSheets";
import type { BoxModel } from "./boxModel";
import { boxModelOf } from "./boxModel";

export type Quad = [ Point, Point, Point, Point ];

export type BoxQuads = Record<keyof BoxModel, Quad>;

type Placement = { element: Element; matrix: DOMMatrix; origin: number[]; box: Rect };

const markAttribute = "data-st-untransformed";
const untransformCss =
	`[${markAttribute}] { transform: none !important; rotate: none !important; scale: none !important; translate: none !important; transition: none !important; }`;
const sheets = new WeakMap<Document | ShadowRoot, CSSStyleSheet>();

const hasTransform = ( style: CSSStyleDeclaration ) =>
	style.transform !== "none"
	|| style.rotate !== "none"
	|| style.scale !== "none"
	|| style.translate !== "none";

const rotateFunction = ( value: string ) => {
	const parts = value.split( " " );
	if ( parts.length === 1 ) return `rotate(${value})`;
	if ( parts.length === 2 ) return `rotate${parts[0]?.toUpperCase()}(${parts[1]})`;
	return `rotate3d(${parts.join( ", " )})`;
};

const scaleFunction = ( value: string ) => {
	const parts = value.split( " " );
	return parts.length === 3 ? `scale3d(${parts.join( ", " )})` : `scale(${parts.join( ", " )})`;
};

const referenceSizeOf = ( element: Element ) => {
	if ( element instanceof HTMLElement ) return [ element.offsetWidth, element.offsetHeight ];
	if ( element instanceof SVGGraphicsElement ) {
		const { width, height } = element.getBBox();
		return [ width, height ];
	}
	return [ 0, 0 ];
};

const resolvedTranslate = ( element: Element, value: string ) => {
	const size = referenceSizeOf( element );
	return [ ...value.split( " " ), "0px", "0px" ]
		.slice( 0, 3 )
		.map( ( part, index ) =>
			part.endsWith( "%" ) ? `${( parseFloat( part ) / 100 ) * ( size[index] ?? 0 )}px` : part
		)
		.join( ", " );
};

const matrixOf = ( element: Element, style: CSSStyleDeclaration ) => {
	const functions = [
		style.translate === "none"
			? ""
			: `translate3d(${resolvedTranslate( element, style.translate )})`,
		style.rotate === "none" ? "" : rotateFunction( style.rotate ),
		style.scale === "none" ? "" : scaleFunction( style.scale ),
		style.transform === "none" ? "" : style.transform
	]
		.filter( Boolean );
	try {
		return new DOMMatrix( functions.join( " " ) );
	} catch {
		return new DOMMatrix();
	}
};

const lengths = ( value: string ) => value.split( " " ).map( ( part ) => parseFloat( part ) || 0 );

const chainOf = ( element: Element ) => {
	const chain: Element[] = [];
	for (
		let current: Element | null = element;
		current;
		current = parentAcrossShadows( current )
	) {
		chain.push( current );
	}
	return chain;
};

const scopeOf = ( element: Element ) => {
	const root = element.getRootNode();
	return root instanceof ShadowRoot ? root : document;
};

const withoutTransforms = <Result>( elements: Element[], read: () => Result ): Result => {
	const scopes = [ ...new Set( elements.map( scopeOf ) ) ];
	for ( const scope of scopes ) {
		const sheet = sheets.get( scope ) ?? markOwnSheet( new CSSStyleSheet() );
		if ( !sheets.has( scope ) ) {
			sheet.replaceSync( untransformCss );
			sheets.set( scope, sheet );
		}
		scope.adoptedStyleSheets = [ ...scope.adoptedStyleSheets, sheet ];
	}
	elements.forEach( ( element ) => element.setAttribute( markAttribute, "" ) );
	try {
		return read();
	} finally {
		elements.forEach( ( element ) => element.removeAttribute( markAttribute ) );
		for ( const scope of scopes ) {
			const sheet = sheets.get( scope );
			scope.adoptedStyleSheets = scope.adoptedStyleSheets.filter( ( adopted ) =>
				adopted !== sheet
			);
		}
	}
};

const cornersOf = ( { left, top, width, height }: Rect ): Quad => [
	{ x: left, y: top },
	{ x: left + width, y: top },
	{ x: left + width, y: top + height },
	{ x: left, y: top + height }
];

const around = ( origin: number[], matrix: DOMMatrix ) => {
	const [ x = 0, y = 0, z = 0 ] = origin;
	return new DOMMatrix().translate( x, y, z ).multiply( matrix ).translate( -x, -y, -z );
};

const project = ( matrix: DOMMatrix, { x, y }: Point ): Point => {
	const point = matrix.transformPoint( new DOMPoint( x, y, 0, 1 ) );
	return { x: point.x / point.w, y: point.y / point.w };
};

export const ownTransformShiftOf = ( element: Element ): Point => {
	const style = getComputedStyle( element );
	if ( !hasTransform( style ) ) return { x: 0, y: 0 };
	const [ width = 0, height = 0 ] = referenceSizeOf( element );
	const matrix = around( lengths( style.transformOrigin ), matrixOf( element, style ) );
	const corners = cornersOf( { left: 0, top: 0, width, height } ).map( ( corner ) =>
		project( matrix, corner )
	);
	return {
		x: Math.min( ...corners.map( ( { x } ) => x ) ),
		y: Math.min( ...corners.map( ( { y } ) => y ) )
	};
};

export const transformChainOf = ( element: Element ) =>
	chainOf( element ).filter( ( current ) => hasTransform( getComputedStyle( current ) ) );

const placementsOf = ( transformed: Element[] ): Placement[] =>
	transformed.map( ( current ) => {
		const style = getComputedStyle( current );
		return {
			element: current,
			matrix: matrixOf( current, style ),
			origin: lengths( style.transformOrigin ),
			box: current.getBoundingClientRect()
		};
	} );

const perspectiveOf = ( element: Element ) => {
	const parent = parentAcrossShadows( element );
	if ( !parent ) return null;
	const style = getComputedStyle( parent );
	if ( style.perspective === "none" ) return null;
	const distance = parseFloat( style.perspective );
	const [ originX = 0, originY = 0 ] = lengths( style.perspectiveOrigin );
	const box = parent.getBoundingClientRect();
	const matrix = new DOMMatrix();
	matrix.m34 = -1 / distance;
	return around( [ box.left + originX, box.top + originY, 0 ], matrix );
};

export const untransformedBoxOf = ( element: Element ) => {
	const transformed = transformChainOf( element );
	if ( transformed.length === 0 ) return null;
	return withoutTransforms( chainOf( element ), () => boxModelOf( element ) );
};

export const boxQuadsOf = ( element: Element ): BoxQuads | null => {
	const transformed = transformChainOf( element );
	if ( transformed.length === 0 ) return null;
	const styles = transformed.map( ( current ) => getComputedStyle( current ) );
	const matrices = styles.map( ( style, index ) =>
		matrixOf( transformed[index] ?? element, style )
	);
	const origins = styles.map( ( style ) => lengths( style.transformOrigin ) );
	const { box, placements, perspectives } = withoutTransforms( chainOf( element ), () => ( {
		box: boxModelOf( element ),
		placements: placementsOf( transformed ).map( ( placement, index ) => ( {
			...placement,
			matrix: matrices[index] ?? placement.matrix,
			origin: origins[index] ?? placement.origin
		} ) ),
		perspectives: transformed.map( perspectiveOf )
	} ) );
	const mapPoint = ( point: Point ) =>
		placements.reduce( ( current, placement, index ) => {
			const local = around(
				[
					placement.box.left + ( placement.origin[0] ?? 0 ),
					placement.box.top + ( placement.origin[1] ?? 0 ),
					placement.origin[2] ?? 0
				],
				placement.matrix
			);
			const perspective = perspectives[index];
			return project( perspective ? perspective.multiply( local ) : local, current );
		}, point );
	const quadOf = ( rect: Rect ) => cornersOf( rect ).map( mapPoint ) as Quad;
	return {
		margin: quadOf( box.margin ),
		border: quadOf( box.border ),
		padding: quadOf( box.padding ),
		content: quadOf( box.content )
	};
};

export const boundsOfQuad = ( quad: Quad ): Rect => {
	const xs = quad.map( ( corner ) => corner.x );
	const ys = quad.map( ( corner ) => corner.y );
	const left = Math.min( ...xs );
	const top = Math.min( ...ys );
	return { left, top, width: Math.max( ...xs ) - left, height: Math.max( ...ys ) - top };
};

export const traceQuad = ( context: CanvasRenderingContext2D, quad: Quad ) => {
	const [ first, ...rest ] = quad;
	context.moveTo( first.x, first.y );
	rest.forEach( ( corner ) => context.lineTo( corner.x, corner.y ) );
	context.closePath();
};
