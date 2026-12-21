import type { StyleRule } from "../../../shared/capture/components";
import { meaningfulDeclarations } from "../../../tools/rip/computed";
import type { Sandbox } from "../../../tools/rip/sandbox";
import type { Ghost, MotionRecording, StyleSnapshot } from "./motionRecording";

export type GhostPlacement = Pick<Ghost, "element" | "parent" | "nextSibling">;

export type GhostPart = { element: Element; className: string };

export type GhostParts = { parts: GhostPart[]; rules: StyleRule[]; placements: GhostPlacement[] };

export type GhostOptions = {
	rootClass: string;
	usedClassNames: ReadonlySet<string>;
	sandbox: Sandbox;
	baseNameOf: ( element: Element ) => string;
	readable: ( declaration: string ) => string;
};

const unstyledElements = "script, style, link, meta, noscript, template, title";

export const styleFromSnapshot = ( snapshot: StyleSnapshot ) => {
	const sheet = new CSSStyleSheet();
	sheet.replaceSync( "x {}" );
	const rule = sheet.cssRules[0];
	if ( !( rule instanceof CSSStyleRule ) ) throw new Error( "No rule for the snapshot" );
	for ( const [ property, value ] of snapshot ) rule.style.setProperty( property, value );
	return rule.style;
};

export const uniqueClassNamer = ( rootClass: string, used: ReadonlySet<string> ) => {
	const taken = new Set( used );
	return ( base: string ) => {
		for ( let count = 1;; count++ ) {
			const name = `${rootClass}__${base}${count > 1 ? `-${count}` : ""}`;
			if ( taken.has( name ) ) continue;
			taken.add( name );
			return name;
		}
	};
};

const byLatestDeath = ( first: Ghost, second: Ghost ) => second.diedAt - first.diedAt;

export const ghostPartsOf = (
	recording: MotionRecording,
	{ rootClass, usedClassNames, sandbox, baseNameOf, readable }: GhostOptions
): GhostParts => {
	const nameOf = uniqueClassNamer( rootClass, usedClassNames );
	const styles = new Map<Element, CSSStyleDeclaration>();
	const styleOf = ( element: Element ) => {
		const known = styles.get( element );
		if ( known ) return known;
		const snapshot = recording.snapshots.get( element );
		if ( !snapshot ) return null;
		const style = styleFromSnapshot( snapshot );
		styles.set( element, style );
		return style;
	};
	const parentStyleOf = ( element: Element, ghost: Ghost ) => {
		const parent = element === ghost.element ? ghost.parent : element.parentElement;
		if ( !parent ) return null;
		return styleOf( parent ) ?? ( parent.isConnected ? getComputedStyle( parent ) : null );
	};
	const ghosts = [ ...recording.ghosts ].sort( byLatestDeath );
	const parts: GhostPart[] = [];
	const rules: StyleRule[] = [];
	for ( const ghost of ghosts ) {
		for ( const element of [ ghost.element, ...ghost.element.querySelectorAll( "*" ) ] ) {
			const style = element.matches( unstyledElements ) ? null : styleOf( element );
			if ( !style ) continue;
			const className = nameOf( baseNameOf( element ) );
			const declarations = meaningfulDeclarations(
				style,
				sandbox.defaultsFor( element ),
				parentStyleOf( element, ghost ),
				sandbox,
				element
			)
				.filter( ( declaration ) => !declaration.startsWith( "--" ) )
				.map( readable );
			parts.push( { element, className } );
			rules.push( { state: "default", className, pseudoElement: "", declarations } );
		}
	}
	return {
		parts,
		rules,
		placements: ghosts.map( ( { element, parent, nextSibling } ) => ( {
			element,
			parent,
			nextSibling
		} ) )
	};
};
