import { colorMatrixValues, visionMatrices } from "../../shared/color/visionMatrices";
import type { Vision } from "../../shared/toolViews";
import { createElement } from "../../ui/dom";

const svgNamespace = "http://www.w3.org/2000/svg";
const filterPrefix = "st-vision-";
const veilClass = "vision";

const svgElement = ( name: string, attributes: Record<string, string> ) => {
	const element = document.createElementNS( svgNamespace, name );
	Object.entries( attributes ).forEach( ( [ key, value ] ) =>
		element.setAttribute( key, value )
	);
	return element;
};

const filtersOf = () => {
	const svg = svgElement( "svg", {
		class: "visionFilters",
		width: "0",
		height: "0",
		"aria-hidden": "true"
	} );
	Object.entries( visionMatrices ).forEach( ( [ vision, matrix ] ) => {
		const filter = svgElement( "filter", {
			id: `${filterPrefix}${vision}`,
			"color-interpolation-filters": "linearRGB"
		} );
		filter.append(
			svgElement( "feColorMatrix", { type: "matrix", values: colorMatrixValues( matrix ) } )
		);
		svg.append( filter );
	} );
	return svg;
};

export const isSimulatingVision = ( shadowRoot: ShadowRoot ) =>
	shadowRoot.querySelector( `.${veilClass}` ) !== null;

export const createVisionLayer = ( shadowRoot: ShadowRoot ) => {
	const filters = filtersOf();
	const veil = createElement( "div", { class: veilClass, "aria-hidden": "true" } );

	const set = ( vision: Vision ) => {
		if ( vision === "none" ) {
			filters.remove();
			veil.remove();
			return;
		}
		veil.style.backdropFilter = `url(#${filterPrefix}${vision})`;
		if ( !veil.isConnected ) shadowRoot.prepend( filters, veil );
	};

	return { set };
};
