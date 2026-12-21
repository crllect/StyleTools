export const lineColor = "#262830";

export const hoveredLineColor = "#4a4e5e";

export const chromeStops: readonly (readonly [ number, string ])[] = [
	[ 0, "#9fb4ff" ],
	[ 0.32, "#eef2ff" ],
	[ 0.58, "#b39dff" ],
	[ 0.84, "#7fe0d8" ],
	[ 1, "#c7d2ff" ]
];

export const fadingStops: readonly (readonly [ number, string ])[] = [
	...chromeStops.slice( 0, 4 ).map( ( [ offset, color ] ) => [ offset * 0.6, color ] as const ),
	[ 1, "rgb(13 14 17 / 0)" ]
];

export const secondaryFadingStops: readonly (readonly [ number, string ])[] = [
	[ 0, "#7fe0d8" ],
	[ 0.2, "#c7d2ff" ],
	[ 0.42, "#b39dff" ],
	[ 1, "rgb(13 14 17 / 0)" ]
];

export const glowStops: readonly (readonly [ number, string ])[] = [
	[ 0, "rgb(159 180 255 / 0)" ],
	[ 0.3, "#b9c6ff" ],
	[ 0.5, "#eef2ff" ],
	[ 0.7, "#c3b0ff" ],
	[ 1, "rgb(127 224 216 / 0)" ]
];

const tabHeight = 30;
const radius = 12;
const shoulder = 40;
const leftFade = 96;
const topFade = 160;
const rightFade = 96;
const bottomFade = 160;
const titlePadding = 12;

export type WindowShape = { width: number; height: number; tab: number | null };

const crisp = ( value: number ) => value + 0.5;

const tabEdge = ( tab: number ) =>
	`L ${tab} ${crisp( 0 )} C ${tab + shoulder * 0.55} ${crisp( 0 )} ${tab + shoulder * 0.45} ${
		crisp( tabHeight )
	} ${tab + shoulder} ${crisp( tabHeight )}`;

export const windowPaths = ( { width, height, tab }: WindowShape ) => {
	const top = tab === null ? 0 : tabHeight;
	const right = width - 0.5;
	const bottom = height - 0.5;
	const corner = `M ${crisp( 0 )} ${radius} Q ${crisp( 0 )} ${crisp( 0 )} ${crisp( radius )} ${
		crisp( 0 )
	}`;
	const acrossTop = tab === null ? "" : tabEdge( tab );
	const outline = `${corner} ${acrossTop} L ${width - radius} ${crisp( top )} Q ${right} ${
		crisp( top )
	} ${right} ${top + radius} L ${right} ${height - radius} Q ${right} ${bottom} ${
		width - radius
	} ${bottom} L ${radius} ${bottom} Q ${crisp( 0 )} ${bottom} ${crisp( 0 )} ${height - radius} Z`;
	const tabFill = tab === null
		? null
		: `${corner} ${tabEdge( tab )} L ${crisp( 0 )} ${crisp( tabHeight )} Z`;
	const leftEnd = Math.min( radius + leftFade, height - radius );
	const rightEnd = Math.max( height - radius - rightFade, top + radius );
	const bottomEnd = Math.max( width - radius - bottomFade, radius );
	const topEnd = Math.min( ( tab === null ? radius : tab + shoulder ) + topFade, width - radius );
	return {
		outline,
		tabFill,
		tabHeight,
		leftEnd,
		topEnd,
		topLine: top,
		leftHighlight: `M ${crisp( 0 )} ${radius} L ${crisp( 0 )} ${leftEnd}`,
		topHighlight: `${corner} ${acrossTop} L ${topEnd} ${crisp( top )}`,
		rightEnd,
		bottomEnd,
		bottomLine: bottom,
		rightHighlight: `M ${right} ${height - radius} L ${right} ${rightEnd}`,
		bottomHighlight: `M ${right} ${height - radius} Q ${right} ${bottom} ${
			width - radius
		} ${bottom} L ${bottomEnd} ${bottom}`,
		radius
	};
};

export const titleWidthOf = ( title: Element | null ) => {
	if ( !title ) return null;
	const range = document.createRange();
	range.selectNodeContents( title );
	const style = getComputedStyle( title );
	const visible = title.clientWidth
		- parseFloat( style.paddingLeft )
		- parseFloat( style.paddingRight );
	const width = Math.min( range.getBoundingClientRect().width, visible );
	return width > 0 ? width + titlePadding : null;
};

export const riseShoulder = 12;
const riseHeight = 5;
const glowReach = 28;
const railFade = 24;

export type FrameShape = {
	width: number;
	height: number;
	railEdge: number;
	base: number;
	tabLeft: number;
	tabRight: number;
	lift: number;
	corner: number;
};

const up = ( x: number, base: number, top: number ) =>
	`C ${x - riseShoulder * 0.45} ${base} ${x - riseShoulder * 0.55} ${top} ${x} ${top}`;

const down = ( x: number, base: number, top: number ) =>
	`C ${x + riseShoulder * 0.55} ${top} ${x + riseShoulder * 0.45} ${base} ${
		x + riseShoulder
	} ${base}`;

export const framePaths = (
	{ width, height, railEdge, base, tabLeft, tabRight, lift, corner }: FrameShape
) => {
	const top = base - riseHeight * lift;
	const riseStart = tabLeft - riseShoulder;
	const isLifted = lift > 0 && tabRight >= tabLeft;
	const rise = isLifted
		? `L ${riseStart} ${base} ${up( tabLeft, base, top )} L ${tabRight} ${top} ${
			down( tabRight, base, top )
		}`
		: "";
	const glowFrom = riseStart - glowReach;
	const glowTo = tabRight + riseShoulder + glowReach;
	const turn = `L ${railEdge} ${base + corner} Q ${railEdge} ${base} ${
		railEdge + corner
	} ${base}`;
	const fadesDownRail = glowFrom < railEdge + corner;
	const glowStart = fadesDownRail
		? `M ${railEdge} ${base + railFade} ${turn}`
		: `M ${glowFrom} ${base}`;
	return {
		outline: `M ${railEdge} ${height} ${turn} ${rise} L ${width} ${base}`,
		glow: isLifted ? `${glowStart} ${rise} L ${glowTo} ${base}` : null,
		glowFrom,
		glowTo,
		glowOpacity: lift,
		fadesDownRail,
		fadeTop: base + corner,
		fadeBottom: base + railFade,
		railEdge
	};
};

export type TreeNode = { x: number; y: number; depth: number; selected: boolean };

const branchCorner = 8;
const trunkOffset = 3.5;
const branchGap = 4;

const branchOf = ( parent: TreeNode, node: TreeNode ) => {
	const trunk = parent.x + trunkOffset;
	const start = parent.y + branchCorner;
	const end = Math.max( node.x - branchGap, trunk );
	const corner = Math.max( 0, Math.min( branchCorner, end - trunk, node.y - start ) );
	return {
		d: `M ${trunk} ${start} L ${trunk} ${node.y - corner} Q ${trunk} ${node.y} ${
			trunk + corner
		} ${node.y} L ${end} ${node.y}`,
		from: [ trunk, start ] as const,
		to: [ end, node.y ] as const
	};
};

export const branchPaths = ( nodes: TreeNode[] ) => {
	const ancestors: TreeNode[] = [];
	return nodes
		.flatMap( ( node, index ) => {
			while ( ( ancestors[ancestors.length - 1]?.depth ?? -1 ) >= node.depth ) {
				ancestors.pop();
			}
			const parent = ancestors[ancestors.length - 1];
			ancestors.push( node );
			return parent
				? [ { selected: node.selected, index, ...branchOf( parent, node ) } ]
				: [];
		} )
		.sort( ( a, b ) => Number( a.selected ) - Number( b.selected ) );
};
