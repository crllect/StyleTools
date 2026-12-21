const cycleMs = 3000;
const svgNamespace = "http://www.w3.org/2000/svg";
const iconPaths = [
	"M20 30h40",
	"M20 50h40",
	"M20 70h40",
	"M90 30l20 20-20 20",
	"M140 30a20 20 0 1 0 0.1 0",
	"M180 30v40"
];

const svgElement = ( name, attributes ) => {
	const element = document.createElementNS( svgNamespace, name );
	for ( const [ key, value ] of Object.entries( attributes ) ) element.setAttribute( key, value );
	return element;
};

const buildHero = () => {
	const hero = document.createElement( "div" );
	hero.className = "hero";
	const svg = svgElement( "svg", { viewBox: "0 0 320 200" } );
	const icons = iconPaths.map( ( d ) =>
		svgElement( "path", { class: "icon", d, pathLength: "1", "stroke-dasharray": "0 1" } )
	);
	const logo = svgElement( "g", { class: "logo" } );
	logo.append( svgElement( "circle", { cx: "240", cy: "120", r: "40" } ) );
	logo.style.transformOrigin = "50% 50%";
	logo.style.transformBox = "fill-box";
	svg.append( ...icons, logo );
	hero.append( svg );
	svg.animate( [ { opacity: 0 }, { opacity: 1 } ], { duration: 300, fill: "both" } );
	return { hero, icons, logo };
};

const ease = ( progress ) => 1 - ( 1 - progress ) ** 3;

const drawIcons = ( icons, elapsed ) =>
	icons.forEach( ( icon, index ) => {
		const progress = Math.min( 1, Math.max( 0, ( elapsed - 200 - index * 120 ) / 600 ) );
		icon.setAttribute( "stroke-dasharray", `${ease( progress )} 1` );
	} );

const moveLogo = ( logo, elapsed ) => {
	const progress = ease( Math.min( 1, Math.max( 0, ( elapsed - 1200 ) / 1000 ) ) );
	const scale = 1 - progress * 0.6;
	logo.style.transform = `translate(${-progress * 180}px, ${-progress * 70}px) scale(${scale})`;
};

const stage = document.getElementById( "stage" );
let current = null;
let startedAt = 0;

const frame = ( now ) => {
	if ( !current || now - startedAt >= cycleMs ) {
		current = buildHero();
		startedAt = now;
		stage.replaceChildren( current.hero );
	}
	const elapsed = now - startedAt;
	drawIcons( current.icons, elapsed );
	moveLogo( current.logo, elapsed );
	requestAnimationFrame( frame );
};

requestAnimationFrame( frame );
