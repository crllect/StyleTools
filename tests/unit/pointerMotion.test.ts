import { describe, expect, test } from "bun:test";
import type { FitFrame, ScriptFollower } from "../../src/core/capture/motion/pointerMotion";
import { fitAngleFollower, fitPlanarFollower, pointerFollowersOf, rotateChannels, transformRotateChannels, transformTranslateChannels, translateChannels, writePointerScript } from "../../src/core/capture/motion/pointerMotion";

type Point = { x: number; y: number };

const eye: Point = { x: 400, y: 300 };
const pupilRadius = 6;
const circle = ( count: number, radius: number, center: Point ) =>
	Array.from( { length: count }, ( _, index ) => {
		const angle = ( index / count ) * Math.PI * 2;
		return {
			x: center.x + Math.cos( angle ) * radius,
			y: center.y + Math.sin( angle ) * radius
		};
	} );

const pupilOffset = ( pointer: Point ): Point => {
	const dx = pointer.x - eye.x;
	const dy = pointer.y - eye.y;
	const distance = Math.hypot( dx, dy ) || 1;
	const reach = Math.min( pupilRadius, distance * 0.05 );
	return { x: ( dx / distance ) * reach, y: ( dy / distance ) * reach };
};

const pupilFrames = ( pointers: Point[] ): FitFrame[] =>
	pointers.map( ( pointer ) => {
		const offset = pupilOffset( pointer );
		return {
			pointer,
			parent: eye,
			own: { x: eye.x + offset.x, y: eye.y + offset.y },
			values: [ offset.x, offset.y ]
		};
	} );

const arrowCenter: Point = { x: 200, y: 120 };
const arrowAngle = ( pointer: Point ) =>
	( Math.atan2( pointer.y - arrowCenter.y, pointer.x - arrowCenter.x ) * 180 ) / Math.PI + 90;

const arrowFrames = ( pointers: Point[] ): FitFrame[] =>
	pointers.map( ( pointer ) => ( {
		pointer,
		parent: { x: arrowCenter.x - 20, y: arrowCenter.y },
		own: arrowCenter,
		values: [ arrowAngle( pointer ) ]
	} ) );

const pointerPath = [
	...circle( 40, 180, eye ),
	...circle( 30, 60, eye ),
	...circle( 20, 30, eye )
];

describe("value channels", () => {
	test("reads translate, rotate and transform matrices", () => {
		expect( translateChannels( "3px -2.5px" ) ).toEqual( [ 3, -2.5 ] );
		expect( translateChannels( "none" ) ).toEqual( [ 0, 0 ] );
		expect( translateChannels( "10%" ) ).toBeNull();
		expect( rotateChannels( "45deg" ) ).toEqual( [ 45 ] );
		expect( transformTranslateChannels( "matrix(1, 0, 0, 1, 4, 5)" ) ).toEqual( [ 4, 5 ] );
		expect( transformTranslateChannels( "matrix(0, 1, -1, 0, 0, 0)" ) ).toBeNull();
		const [ angle ] = transformRotateChannels( "matrix(0, 1, -1, 0, 0, 0)" ) ?? [];
		expect( angle ).toBeCloseTo( 90 );
	});
});

describe("fitting", () => {
	test("a pupil that leans towards the pointer is a direction clamp", () => {
		const fit = fitPlanarFollower( pupilFrames( pointerPath ), {
			axes: [ true, true ],
			isOffset: true
		} );
		expect( fit?.mapping.kind ).toBe( "direction" );
		if ( fit?.mapping.kind !== "direction" ) return;
		expect( fit.mapping.radius ).toBeCloseTo( pupilRadius, 1 );
		expect( fit.mapping.gain ?? 0 ).toBeCloseTo( 0.05, 2 );
		expect( fit.error ).toBeLessThan( 0.5 );
	});

	test("an arrow that faces the pointer is an angle", () => {
		const fit = fitAngleFollower( arrowFrames( circle( 48, 150, arrowCenter ) ), false );
		expect( fit?.mapping.kind ).toBe( "angle" );
		if ( fit?.mapping.kind !== "angle" ) return;
		expect( fit.mapping.gain ).toBe( 1 );
		expect( fit.mapping.offset ).toBeCloseTo( 90, 1 );
		expect( fit.anchor.offset.x ).toBeCloseTo( 20 );
	});

	test("parallax that moves with the viewport position is linear", () => {
		const frames = circle( 40, 300, { x: 600, y: 400 } ).map( ( pointer ) => ( {
			pointer,
			parent: { x: 100, y: 100 },
			own: { x: 100, y: 100 },
			values: [ pointer.x * 0.02 - 12, pointer.y * -0.03 + 12 ]
		} ) );
		const fit = fitPlanarFollower( frames, { axes: [ true, true ], isOffset: true } );
		expect( fit?.mapping.kind ).toBe( "linear" );
		if ( fit?.mapping.kind !== "linear" ) return;
		expect( fit.mapping.gain.x ).toBeCloseTo( 0.02, 3 );
		expect( fit.mapping.gain.y ).toBeCloseTo( -0.03, 3 );
	});

	test("motion that follows time instead of the pointer is not fitted", () => {
		const frames = pupilFrames( pointerPath ).map( ( frame, index ) => ( {
			...frame,
			values: [ Math.sin( index / 3 ) * 6, Math.cos( index / 5 ) * 6 ]
		} ) );
		expect( fitPlanarFollower( frames, { axes: [ true, true ], isOffset: true } ) ).toBeNull();
	});

	test("a pointer that barely moved is not enough", () => {
		const still = pupilFrames( circle( 30, 5, { x: 600, y: 300 } ) );
		expect( fitPlanarFollower( still, { axes: [ true, true ], isOffset: true } ) ).toBeNull();
	});
});

describe("followers from a recording", () => {
	test("picks the property each element follows the pointer with", () => {
		const pointers = pointerPath;
		const frames = pointers.map( ( pointer, index ) => {
			const offset = pupilOffset( pointer );
			return {
				time: index * 16,
				pointer,
				parent: eye,
				own: { x: eye.x + offset.x, y: eye.y + offset.y },
				inline: {}
			};
		} );
		const samples = pointers.map( ( pointer, index ) => {
			const offset = pupilOffset( pointer );
			return { time: index * 16, value: `${offset.x}px ${offset.y}px` };
		} );
		const opacity = pointers.map( ( _, index ) => ( {
			time: index * 16,
			value: String( index % 2 )
		} ) );
		const pupil = { name: "pupil" };
		const followers = pointerFollowersOf(
			new Map( [ [
				pupil,
				new Map( [ [ "translate", samples ], [ "opacity", opacity ] ] )
			] ] ),
			new Map( [ [ pupil, frames ] ] ),
			() => false
		);
		expect( followers ).toHaveLength( 1 );
		expect( followers[0]?.properties ).toEqual( [ "translate" ] );
		expect( followers[0]?.mapping.kind ).toBe( "direction" );
	});

	test("a transform that eases behind the pointer is fitted on the value the page set", () => {
		const lag = 12;
		const offsets = pointerPath.map( pupilOffset );
		const lagging = ( index: number ) => offsets[Math.max( 0, index - lag )] ?? { x: 0, y: 0 };
		const frames = pointerPath.map( ( pointer, index ) => {
			const shown = lagging( index );
			const target = offsets[index] ?? { x: 0, y: 0 };
			return {
				time: index * 16,
				pointer,
				parent: eye,
				own: { x: eye.x + shown.x, y: eye.y + shown.y },
				inline: { transform: `matrix(1, 0, 0, 1, ${target.x}, ${target.y})` }
			};
		} );
		const samples = pointerPath.map( ( _, index ) => {
			const shown = lagging( index );
			return { time: index * 16, value: `matrix(1, 0, 0, 1, ${shown.x}, ${shown.y})` };
		} );
		const pupil = { name: "pupil" };
		const tracks = new Map( [ [ pupil, new Map( [ [ "transform", samples ] ] ) ] ] );
		const followers = pointerFollowersOf(
			tracks,
			new Map( [ [ pupil, frames ] ] ),
			() => false
		);
		expect( followers ).toHaveLength( 1 );
		expect( followers[0]?.output.kind ).toBe( "transformTranslate" );
		expect( followers[0]?.mapping.kind ).toBe( "direction" );
		const withoutInline = pointerFollowersOf(
			tracks,
			new Map( [ [ pupil, frames.map( ( frame ) => ( { ...frame, inline: {} } ) ) ] ] ),
			() => false
		);
		expect( withoutInline ).toHaveLength( 0 );
	});
});

type FakeElement = {
	style: Record<string, string> & { setProperty: ( name: string, value: string ) => void };
	parentElement: FakeElement | null;
	center: Point;
	getBoundingClientRect: () => { left: number; top: number; width: number; height: number };
};

const fakeElement = ( center: Point, parentElement: FakeElement | null = null ): FakeElement => {
	const style: FakeElement["style"] = {
		setProperty: ( name, value ) => {
			style[name] = value;
		}
	} as FakeElement["style"];
	const element: FakeElement = {
		style,
		parentElement,
		center,
		getBoundingClientRect: () => ( {
			left: element.center.x - 10,
			top: element.center.y - 10,
			width: 20,
			height: 20
		} )
	};
	return element;
};

const runScript = ( script: string, parts: Record<string, FakeElement>, root: FakeElement ) => {
	const listeners = new Map<string, ( event: unknown ) => void>();
	const frames: (() => void)[] = [];
	const fakeDocument = {
		querySelectorAll:
			() => [ { ...root, querySelector: ( selector: string ) => parts[selector] ?? null } ]
	};
	const fakeWindow = {
		addEventListener: ( type: string, listener: ( event: unknown ) => void ) =>
			listeners.set( type, listener )
	};
	new Function( "document", "window", "requestAnimationFrame", script )(
		fakeDocument,
		fakeWindow,
		( callback: () => void ) => frames.push( callback )
	);
	return ( x: number, y: number ) => {
		listeners.get( "pointermove" )?.( { clientX: x, clientY: y } );
		frames.splice( 0 ).forEach( ( frame ) => frame() );
	};
};

describe("the written script", () => {
	test("moves the pupil and turns the arrow like the live page did", () => {
		const pupilFit = fitPlanarFollower( pupilFrames( pointerPath ), {
			axes: [ true, true ],
			isOffset: true
		} );
		const arrowFit = fitAngleFollower( arrowFrames( circle( 48, 150, arrowCenter ) ), false );
		if ( !pupilFit || !arrowFit ) throw new Error( "No fit" );
		const followers: ScriptFollower[] = [
			{
				target: ".eye__pupil",
				properties: [ "translate" ],
				output: { kind: "translate" },
				...pupilFit
			},
			{
				target: ".eye__arrow",
				properties: [ "rotate" ],
				output: { kind: "rotate" },
				...arrowFit
			}
		];
		const script = writePointerScript( ".eye", followers );
		expect( script ).toContain( "pointermove" );
		expect( script ).not.toContain( "function" );
		const eyeElement = fakeElement( eye );
		const pupil = fakeElement( eye, eyeElement );
		const holder = fakeElement( { x: arrowCenter.x - 20, y: arrowCenter.y } );
		const arrow = fakeElement( arrowCenter, holder );
		const move = runScript(
			script,
			{ ".eye__pupil": pupil, ".eye__arrow": arrow },
			eyeElement
		);
		for (
			const pointer of [ { x: 900, y: 300 }, { x: 400, y: 20 }, { x: 410, y: 310 }, {
				x: 0,
				y: 600
			} ]
		) {
			move( pointer.x, pointer.y );
			const [ x = "", y = "" ] = ( pupil.style.translate ?? "" ).split( " " );
			const expected = pupilOffset( pointer );
			expect( Math.abs( parseFloat( x ) - expected.x ) ).toBeLessThan( 2 );
			expect( Math.abs( parseFloat( y ) - expected.y ) ).toBeLessThan( 2 );
			const angle = parseFloat( arrow.style.rotate ?? "" );
			const difference = ( ( ( angle - arrowAngle( pointer ) ) % 360 ) + 540 ) % 360 - 180;
			expect( Math.abs( difference ) ).toBeLessThan( 3 );
		}
	});
});
