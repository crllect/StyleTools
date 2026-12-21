import type { JSX } from "solid-js";
import { Show, onCleanup, onMount } from "solid-js";
import type { FontBases, LengthUnit } from "../../../core/elements/units";
import { formatLengthIn } from "../../../core/elements/units";
import type { Sides } from "../../../shared/properties";
import { WindowOutline } from "./chrome";

const widestSpan = 3;

export const round = ( value: number ) => Math.round( value * 100 ) / 100;

export type Lengths = {
	length: ( pixels: number ) => string;
	sides: ( sides: Sides ) => string;
	css: ( value: string ) => string;
};

const pixelLength = /-?\d*\.?\d+px\b/g;

export const lengthsIn = ( unit: LengthUnit, bases: FontBases ): Lengths => {
	const length = ( pixels: number ) => formatLengthIn( pixels, unit, bases );
	return {
		length,
		css: ( value ) => value.replace( pixelLength, ( match ) => length( parseFloat( match ) ) ),
		sides: ( { top, right, bottom, left } ) => {
			if ( top === bottom && left === right ) {
				return top === left ? length( top ) : `${length( top )}, ${length( left )}`;
			}
			return [ top, right, bottom, left ].map( length ).join( ", " );
		}
	};
};

const lineCountOf = ( element: Element ) => {
	const range = document.createRange();
	range.selectNodeContents( element );
	return new Set( [ ...range.getClientRects() ].map( ( rect ) => Math.round( rect.top ) ) ).size;
};

const spanLongValues = ( fields: HTMLElement ) => {
	for ( const field of fields.querySelectorAll<HTMLElement>( ":scope > .field" ) ) {
		const value = field.querySelector( ".fieldValue" );
		field.style.gridColumn = "";
		for ( let span = 2; value && span <= widestSpan && lineCountOf( value ) > 1; span++ ) {
			field.style.gridColumn = `span ${span}`;
		}
	}
};

const Fields = ( props: { children: JSX.Element } ) => {
	let fields: HTMLDivElement | undefined;
	onMount( () => {
		if ( !fields ) return;
		const target = fields;
		const respan = () => requestAnimationFrame( () => spanLongValues( target ) );
		const resize = new ResizeObserver( respan );
		const mutation = new MutationObserver( respan );
		resize.observe( target );
		mutation.observe( target, { subtree: true, childList: true, characterData: true } );
		onCleanup( () => {
			resize.disconnect();
			mutation.disconnect();
		} );
	} );
	return (
		<div ref={ fields } class="fields">
			{ props.children }
		</div>
	);
};

export const Group = ( props: { title: string; children: JSX.Element } ) => (
	<section class="group">
		<h3 class="groupTitle">
			{ props.title }
		</h3>
		<Fields>
			{ props.children }
		</Fields>
		<WindowOutline />
	</section>
);

export const Field = ( props: { label: string; children: JSX.Element; hint?: string } ) => (
	<div
		class="field"
		title={ props.hint }
	>
		<span class="fieldLabel">
			{ props.label }
		</span>
		<span class="fieldValue">
			{ props.children }
		</span>
	</div>
);

export const Swatch = ( props: { hex: string; opacity: number } ) => (
	<span class="swatchRow">
		<span class="swatch" style={ { background: props.hex, opacity: props.opacity / 100 } } />
		<span>
			{ props.hex.toUpperCase() }
		</span>
		<Show when={ props.opacity < 100 }>
			<span class="muted">
				{ props.opacity }%
			</span>
		</Show>
	</span>
);

export const TokenChip = ( props: { name: string | null } ) => (
	<Show when={ props.name }>
		{ ( name ) => (
			<span class="tokenChip" title="Design token">
				{ name() }
			</span>
		) }
	</Show>
);
