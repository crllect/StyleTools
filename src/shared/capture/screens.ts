export type Annotation = {
	kind: "measurement" | "element";
	label: string;
	left: number;
	top: number;
	width: number;
	height: number;
};

export type ScreenCapture = {
	image: string;
	width: number;
	height: number;
	annotations: Annotation[];
};

const escapeText = ( text: string ) =>
	text.replaceAll( "&", "&amp;" ).replaceAll( "<", "&lt;" ).replaceAll( ">", "&gt;" );

const colors: Record<Annotation["kind"], string> = {
	measurement: "#f24822",
	element: "#6ea8fe"
};

export const screenSvgOf = ( { width, height, annotations }: ScreenCapture ) =>
	`<svg class="annotations" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">${
		annotations
			.map( ( { kind, label, left, top, width: boxWidth, height: boxHeight } ) => {
				const color = colors[kind];
				const labelY = top + boxHeight + 16 > height ? top - 6 : top + boxHeight + 14;
				return `<rect x="${left}" y="${top}" width="${Math.max( boxWidth, 1 )}" height="${
					Math.max( boxHeight, 1 )
				}" fill="none" stroke="${color}" stroke-width="2"/><text x="${left}" y="${labelY}" fill="${color}" font-size="12" font-family="ui-monospace, monospace" paint-order="stroke" stroke="#ffffff" stroke-width="3">${
					escapeText( label )
				}</text>`;
			} )
			.join( "" )
	}</svg>`;

export const screenHtmlOf = ( screen: ScreenCapture ) =>
	`<figure class="screen" style="position: relative; margin: 0; width: ${screen.width}px; height: ${screen.height}px;"><img src="${screen.image}" width="${screen.width}" height="${screen.height}" alt="" style="display: block;"><div style="position: absolute; inset: 0;">${
		screenSvgOf( screen )
	}</div></figure>`;
