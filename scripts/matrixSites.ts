export const matrixSites = [
	"https://tailwindcss.com/",
	"https://v3.tailwindcss.com/",
	"https://getbootstrap.com/",
	"https://ui.shadcn.com/",
	"https://stripe.com/",
	"https://github.com/",
	"https://www.youtube.com/",
	"https://codepen.io/",
	"https://threejs.org/examples/#webgl_animation_keyframes",
	"https://www.figma.com/",
	"https://nextjs.org/",
	"https://daydreamx.pro/app/index.html",
	"https://fern.best",
	"https://lucideon.top",
	"https://gointospace.app",
	"http://localhost:5173"
];

export const sitesMatching = ( filters: string[] ) => [
	...matrixSites.filter( ( site ) =>
		filters.length === 0 || filters.some( ( filter ) => site.includes( filter ) )
	),
	...filters.filter( ( filter ) => /^https?:/.test( filter ) && !matrixSites.includes( filter ) )
];

const settleMsBySite: Record<string, number> = {
	"https://daydreamx.pro/app/index.html": 30_000,
	"https://gointospace.app": 30_000
};

export const settleMsOf = ( site: string, fallbackMs: number ) =>
	settleMsBySite[site] ?? fallbackMs;
