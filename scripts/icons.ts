import { join } from "node:path";
import { chromium } from "playwright";

const iconDirectory = join( import.meta.dir, "../src/icons" );
const sizes = [ 16, 32, 48, 128 ];

const svg = await Bun.file( join( iconDirectory, "icon.svg" ) ).text();
const source = `data:image/svg+xml;base64,${Buffer.from( svg ).toString( "base64" )}`;

const browser = await chromium.launch();
try {
	const page = await browser.newPage();
	await page.setContent(
		`<body style="margin:0">${
			sizes
				.map( ( size ) =>
					`<img id="icon${size}" src="${source}" width="${size}" height="${size}" style="display:block">`
				)
				.join( "" )
		}</body>`
	);
	for ( const size of sizes ) {
		await page.locator( `#icon${size}` ).screenshot( {
			path: join( iconDirectory, `icon${size}.png` ),
			omitBackground: true
		} );
	}
} finally {
	await browser.close();
}
console.log( `Rendered ${sizes.map( ( size ) => `icon${size}.png` ).join( ", " )}` );
