import { describe, expect, test } from "bun:test";
import type { GsapTweenInfo } from "../../src/shared/motion/timeScaleProtocol";
import { parseGsapTweens } from "../../src/shared/motion/timeScaleProtocol";
import { gsapIterations, gsapProgress, gsapSeekSeconds, gsapSpanSeconds } from "../../src/tools/motion/gsapRows";
import type { ScriptDriver, ScriptSample } from "../../src/tools/motion/scriptMotion";
import { changedDeclarations, historyMs, maxSamplesPerTrack, pushScriptSample, scriptSampleAt, scriptSpanOf } from "../../src/tools/motion/scriptMotion";
import { cssValueForAttribute } from "../../src/tools/motion/scriptScrub";
import { beginDelayMs, clockValueMs, groupDrivers, repeatIterations } from "../../src/tools/motion/svgMotion";

const tween = ( changes: Partial<GsapTweenInfo> ): GsapTweenInfo => ( {
	id: 1,
	duration: 2,
	totalDuration: 2,
	repeat: 0,
	repeatDelay: 0,
	delay: 0,
	totalTime: 0,
	ease: "power1.out",
	properties: [ "x" ],
	...changes
} );

describe("SMIL timing", () => {
	test("reads clock values", () => {
		expect( clockValueMs( "2s" ) ).toBe( 2000 );
		expect( clockValueMs( "250ms" ) ).toBe( 250 );
		expect( clockValueMs( "1.5" ) ).toBe( 1500 );
		expect( clockValueMs( "0.5min" ) ).toBe( 30_000 );
		expect( clockValueMs( "00:01.5" ) ).toBe( 1500 );
		expect( clockValueMs( "1:00:02" ) ).toBe( 3_602_000 );
		expect( clockValueMs( "click" ) ).toBeNull();
	});

	test("takes the first begin offset", () => {
		expect( beginDelayMs( "0.4s; 2s" ) ).toBe( 400 );
		expect( beginDelayMs( null ) ).toBe( 0 );
		expect( beginDelayMs( "-1s" ) ).toBe( 0 );
		expect( beginDelayMs( "indefinite" ) ).toBe( 0 );
	});

	test("reads repeats", () => {
		expect( repeatIterations( "indefinite", null ) ).toBeNull();
		expect( repeatIterations( null, "indefinite" ) ).toBeNull();
		expect( repeatIterations( "3", null ) ).toBe( 3 );
		expect( repeatIterations( null, null ) ).toBe( 1 );
	});
});

describe("groupDrivers", () => {
	test("groups items with one signature and one clock", () => {
		const items = [
			{ name: "a", signature: "spin", time: 1000 },
			{ name: "b", signature: "spin", time: 1020 },
			{ name: "c", signature: "spin", time: 1600 },
			{ name: "d", signature: "pulse", time: 1000 },
			{ name: "e", signature: "spin", time: 990 }
		];
		const groups = groupDrivers(
			items,
			( item ) => item.signature,
			( item ) => item.time
		);
		expect( groups.map( ( group ) => group.map( ( item ) => item.name ).join( "" ) ) ).toEqual(
			[
				"abe",
				"c",
				"d"
			]
		);
	});
});

describe("GSAP rows", () => {
	test("a finite tween spans its total duration", () => {
		const finite = tween( { repeat: 1, totalDuration: 4, totalTime: 1 } );
		expect( gsapIterations( finite ) ).toBe( 2 );
		expect( gsapSpanSeconds( finite ) ).toBe( 4 );
		expect( gsapProgress( finite ) ).toBe( 0.25 );
		expect( gsapSeekSeconds( finite, 0.5 ) ).toBe( 2 );
	});

	test("an endless tween scrubs within its current cycle", () => {
		const endless = tween( {
			repeat: -1,
			repeatDelay: 1,
			totalDuration: 1e10,
			totalTime: 7.5
		} );
		expect( gsapIterations( endless ) ).toBeNull();
		expect( gsapSpanSeconds( endless ) ).toBe( 2 );
		expect( gsapProgress( endless ) ).toBeCloseTo( 0.75 );
		expect( gsapSeekSeconds( endless, 0.5 ) ).toBe( 7 );
	});

	test("drops malformed tween lists", () => {
		expect( parseGsapTweens( "not json" ) ).toEqual( [] );
		expect( parseGsapTweens( JSON.stringify( [ tween( {} ), { id: "x" } ] ) ) ).toEqual( [
			tween( {} )
		] );
	});
});

describe("script motion", () => {
	test("lists only changed declarations", () => {
		expect(
			changedDeclarations(
				"transform: translateX(1px); color: red",
				"transform: translateX(2px); color: red; opacity: 0.5"
			)
		)
			.toEqual( [ [ "transform", "translateX(2px)" ], [ "opacity", "0.5" ] ] );
		expect( changedDeclarations( "color: red", null ) ).toEqual( [ [ "color", null ] ] );
	});

	test("keeps ten seconds of history, capped per track", () => {
		const track: ScriptSample[] = [];
		for ( let time = 0; time <= 20_000; time += 10 ) {
			pushScriptSample( track, { time, value: String( time ) } );
		}
		expect( track.length ).toBeLessThanOrEqual( maxSamplesPerTrack );
		expect( track.at( -1 )?.time ).toBe( 20_000 );
		expect( ( track[0]?.time ?? 0 ) >= 20_000 - historyMs ).toBe( true );
	});

	test("holds the last value at a time and spans every track", () => {
		const element = {} as Element;
		const driver: ScriptDriver = {
			id: 1,
			batches: [],
			elements: new Map( [ [
				element,
				new Map( [
					[ "transform", [ { time: 100, value: "a" }, { time: 300, value: "b" } ] ],
					[ "@cx", [ { time: 50, value: "1" }, { time: 400, value: "2" } ] ]
				] )
			] ] )
		};
		expect( scriptSpanOf( driver ) ).toEqual( { start: 50, end: 400 } );
		const transform = driver.elements.get( element )?.get( "transform" ) ?? [];
		expect( scriptSampleAt( transform, 250 )?.value ).toBe( "a" );
		expect( scriptSampleAt( transform, 20 )?.value ).toBe( "a" );
		expect( scriptSampleAt( transform, 350 )?.value ).toBe( "b" );
	});

	test("writes geometry attributes as CSS only where CSS applies", () => {
		expect( cssValueForAttribute( "circle", "cx", "40" ) ).toBe( "40px" );
		expect( cssValueForAttribute( "line", "x1", "40" ) ).toBeNull();
		expect( cssValueForAttribute( "path", "d", "M0 0L10 10" ) ).toBe( "path(\"M0 0L10 10\")" );
		expect( cssValueForAttribute( "rect", "opacity", "0.5" ) ).toBe( "0.5" );
		expect( cssValueForAttribute( "polygon", "points", "0,0 1,1" ) ).toBeNull();
	});
});
