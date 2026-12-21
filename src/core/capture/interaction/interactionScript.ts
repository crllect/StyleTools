import type { ComponentCapture, ComponentState, StyleRule } from "../../../shared/capture/components";
import { cleanCssOf } from "../../../shared/capture/components";
import { nestedBlock } from "../../../shared/capture/nestedCss";
import { meaningfulDeclarations } from "../../../tools/rip/computed";
import type { Sandbox } from "../../../tools/rip/sandbox";
import { htmlElement } from "../../html";
import { cleanMarkupOf, formatHtml } from "../markup/markup";
import { styleFromSnapshot, uniqueClassNamer } from "../motion/ghosts";
import type { RawStyle } from "../states/stateDeltas";
import { followsParent, hasContent, isStepProperty, pseudoElements } from "../states/stateDeltas";
import type { ElementState, InteractionRecording, InteractionSnapshot, InteractionTriggerType, RootFlags } from "./interactionRecording";
import { elementsOf } from "./interactionRecording";

export type ScriptPart = { from: "root"; selector: string } | {
	from: "template";
	template: number;
	selector: string;
};

export type ScriptState = {
	attributes: [ number, string, string | null ][];
	texts: [ number, string ][];
	checked: [ number, boolean ][];
	values: [ number, string ][];
	shown: number[];
	hidden?: number[];
	styled?: number[];
};

export type ScriptTrigger = {
	type: InteractionTriggerType;
	part: number;
	key: string | null;
	next: number[];
	fallback: number;
};

export type InteractionModel = {
	rootSelector: string;
	templates: string[];
	parts: ScriptPart[];
	placements: [ number, number, number | null ][];
	optional: number[];
	states: ScriptState[];
	triggers: ScriptTrigger[];
};

export type RecordedTransition = { trigger: string; to: number };

export type Transitions = Map<string, { next: number[]; fallback: number }>;

export const transitionsOf = ( steps: RecordedTransition[], stateCount: number ): Transitions => {
	const transitions: Transitions = new Map();
	let current = 0;
	for ( const { trigger, to } of steps ) {
		if ( to !== current ) {
			const known = transitions.get( trigger )
				?? { next: Array.from( { length: stateCount }, () => -1 ), fallback: to };
			known.next[current] = to;
			known.fallback = to;
			transitions.set( trigger, known );
		}
		current = to;
	}
	return transitions;
};

const templateLiteral = ( text: string ) =>
	`\`${text.replaceAll( "\\", "\\\\" ).replaceAll( "`", "\\`" ).replaceAll( "${", "\\${" )}\``;

const partLookup = ( part: ScriptPart ) => {
	if ( part.from === "root" ) {
		return part.selector === ":scope"
			? "root"
			: `root.querySelector(${JSON.stringify( part.selector )})`;
	}
	return part.selector === ":scope"
		? `created[${part.template}]`
		: `created[${part.template}]?.querySelector(${JSON.stringify( part.selector )})`;
};

const indent = ( lines: string[], depth = 1 ) =>
	lines.map( ( line ) => ( line ? `${"\t".repeat( depth )}${line}` : line ) );

const listLines = ( name: string, items: string[] ) =>
	items.length === 0
		? [ `const ${name} = [];` ]
		: [ `const ${name} = [`, ...items.map( ( item ) => `\t${item},` ), "];" ];

const stateLine = (
	{ attributes, texts, checked, values, shown, hidden, styled }: ScriptState
) => `{ attributes: ${JSON.stringify( attributes )}, texts: ${JSON.stringify( texts )}, checked: ${
	JSON.stringify( checked )
}, values: ${JSON.stringify( values )}, shown: ${JSON.stringify( shown )}${
	hidden === undefined ? "" : `, hidden: ${JSON.stringify( hidden )}`
}${styled === undefined ? "" : `, styled: ${JSON.stringify( styled )}`} }`;

const triggerLine = ( { type, part, key, next, fallback }: ScriptTrigger ) =>
	`{ type: ${JSON.stringify( type )}, part: ${part}, key: ${JSON.stringify( key )}, next: ${
		JSON.stringify( next )
	}, fallback: ${fallback} }`;

const runtimeLines = [
	"const placeholders = parts.map(() => document.createComment(\"\"));",
	"placements.forEach(([part, parent, before]) => {",
	"\tconst next = before === null ? null : parts[before];",
	"\tparts[parent]?.insertBefore(placeholders[part], next?.parentNode === parts[parent] ? next : null);",
	"});",
	"const show = (part, isShown) => {",
	"\tconst element = parts[part];",
	"\tif (!element) return;",
	"\tif (isShown && placeholders[part].isConnected) placeholders[part].replaceWith(element);",
	"\tif (!isShown && element.isConnected) element.replaceWith(placeholders[part]);",
	"};",
	"let state = 0;",
	"const apply = (next) => {",
	"\tstate = next;",
	"\troot.setAttribute(\"data-step\", String(next));",
	"\tconst { attributes, texts, checked, values, shown, hidden, styled } = states[next];",
	"\tattributes.forEach(([part, name, value]) => {",
	"\t\tif (value === null) parts[part]?.removeAttribute(name);",
	"\t\telse parts[part]?.setAttribute(name, value);",
	"\t});",
	"\ttexts.forEach(([part, text]) => {",
	"\t\tif (parts[part]) parts[part].textContent = text;",
	"\t});",
	"\tchecked.forEach(([part, isChecked]) => {",
	"\t\tif (parts[part]) parts[part].checked = isChecked;",
	"\t});",
	"\tvalues.forEach(([part, value]) => {",
	"\t\tif (parts[part]) parts[part].value = value;",
	"\t});",
	"\tstyled?.forEach((part) => parts[part]?.setAttribute(\"data-step\", String(next)));",
	"\tif (hidden) {",
	"\t\tshown.forEach((part) => show(part, true));",
	"\t\thidden.forEach((part) => show(part, false));",
	"\t} else {",
	"\t\toptional.forEach((part) => show(part, shown.includes(part)));",
	"\t}",
	"};",
	"const isHover = (type) => type === \"pointerenter\" || type === \"pointerleave\";",
	"new Set(triggers.map(({ type }) => type)).forEach((type) => {",
	"\troot.addEventListener(type, (event) => {",
	"\t\tconst trigger = triggers.find((candidate) =>",
	"\t\t\tcandidate.type === type",
	"\t\t\t&& (candidate.key === null || candidate.key === event.key)",
	"\t\t\t&& (isHover(type) ? event.target === parts[candidate.part] : parts[candidate.part]?.contains(event.target))",
	"\t\t);",
	"\t\tif (!trigger) return;",
	"\t\tif (type === \"click\" && event.target.closest(\"a[href]\")) event.preventDefault();",
	"\t\tconst next = trigger.next[state];",
	"\t\tapply(next >= 0 ? next : trigger.fallback);",
	"\t}, isHover(type));",
	"});",
	"apply(0);"
];

export const writeInteractionScript = ( model: InteractionModel ) => {
	if ( model.triggers.length === 0 ) return "";
	return [
		"(() => {",
		...indent( [
			...listLines( "templates", model.templates.map( templateLiteral ) ),
			...listLines( "states", model.states.map( stateLine ) ),
			...listLines( "triggers", model.triggers.map( triggerLine ) ),
			`const optional = ${JSON.stringify( model.optional )};`,
			`const placements = ${JSON.stringify( model.placements )};`,
			`document.querySelectorAll(${
				JSON.stringify( model.rootSelector )
			}).forEach((root) => {`,
			...indent( [
				"const created = templates.map((html) => {",
				"\tconst holder = document.createElement(\"template\");",
				"\tholder.innerHTML = html;",
				"\treturn holder.content.firstElementChild;",
				"});",
				...listLines( "parts", model.parts.map( partLookup ) ),
				...runtimeLines
			] ),
			"});"
		] ),
		"})();"
	]
		.join( "\n" );
};

export type InteractionContext = {
	root: Element;
	rootClass: string;
	classOf: ReadonlyMap<Element, string>;
	usedClassNames: ReadonlySet<string>;
	stateRules: StyleRule[];
	sandbox: Sandbox;
	baseNameOf: ( element: Element ) => string;
	readable: ( declaration: string ) => string;
};

type Template = { top: Element; html: string; parent: Element | null; before: Element | null };

type NewPart = { className: string; template: number; isTop: boolean };

const markupSkipped = "style, link, script, noscript, template:not([shadowrootmode])";

export const partSelectorOf = (
	element: Element,
	root: Element,
	classOf: ReadonlyMap<Element, string>
): string => {
	if ( element === root ) return ":scope";
	const className = classOf.get( element );
	if ( className ) return `.${className}`;
	const parent = element.parentElement;
	if ( !parent || !root.contains( parent ) ) return ":scope";
	const position = [ ...parent.children ]
		.filter( ( child ) => !child.matches( markupSkipped ) )
		.indexOf( element ) + 1;
	return `${partSelectorOf( parent, root, classOf )} > :nth-child(${position})`;
};

const propertyOf = ( declaration: string ) =>
	declaration.slice( 0, declaration.indexOf( ":" ) ).trim();

const flagStates: [ keyof RootFlags, ComponentState ][] = [
	[ "hover", "hover" ],
	[ "focus", "focus" ],
	[ "pressed", "pressed" ]
];

export const createInteractionBook = ( context: InteractionContext ) => {
	const { root, rootClass, classOf, usedClassNames, sandbox, baseNameOf, readable } = context;
	const initialSelectors = new Map(
		elementsOf( root ).map( (
			element
		) => [ element, partSelectorOf( element, root, classOf ) ] )
	);
	const nameOf = uniqueClassNamer( rootClass, usedClassNames );
	const templates: Template[] = [];
	const newParts = new Map<Element, NewPart>();
	const rules: StyleRule[] = [];

	const declarationsOf = ( element: Element ) =>
		meaningfulDeclarations(
			getComputedStyle( element ),
			sandbox.defaultsFor( element ),
			element.parentElement ? getComputedStyle( element.parentElement ) : null,
			sandbox,
			element
		)
			.filter( ( declaration ) => !declaration.startsWith( "--" ) )
			.map( readable );

	const describe = ( elements: Element[] ) => {
		const fresh = new Set( elements );
		const tops = elements.filter( ( element ) =>
			!element.parentElement || !fresh.has( element.parentElement )
		);
		for ( const top of tops ) {
			const inside = [ top, ...top.querySelectorAll( "*" ) ].filter( ( element ) =>
				fresh.has( element )
			);
			const nodes = inside.map( ( element ) => ( {
				element,
				className: nameOf( baseNameOf( element ) )
			} ) );
			nodes.forEach( ( { element, className } ) =>
				rules.push( {
					state: "default",
					className,
					pseudoElement: "",
					declarations: declarationsOf( element )
				} )
			);
			const markup = cleanMarkupOf( top, nodes, { isAuthored: () => false } );
			const template = templates.length;
			templates.push( {
				top,
				html: formatHtml( markup ),
				parent: top.parentElement,
				before: top.nextElementSibling
			} );
			nodes.forEach( ( { element, className } ) =>
				newParts.set( element, { className, template, isTop: element === top } )
			);
		}
	};

	return { describe, initialSelectors, templates, newParts, rules, context };
};

export type InteractionBook = ReturnType<typeof createInteractionBook>;

type Baseline = {
	style: RawStyle;
	pseudo: RawStyle[];
	flags: RootFlags;
	isRendered: boolean;
};

type Look = {
	present: Set<Element>;
	deltas: Map<Element, string[]>;
	pseudoDeltas: Map<Element, Map<string, string[]>>;
	elements: ReadonlyMap<Element, ElementState>;
};

type StateChanges = {
	changed: Set<Element>;
	styled: Set<Element>;
	shown: Set<Element>;
	hidden: Set<Element>;
};

const statePropertiesOf = ( stateRules: StyleRule[] ) => {
	const byClass = new Map<string, Map<ComponentState, Set<string>>>();
	for ( const rule of stateRules ) {
		if ( rule.state === "default" ) continue;
		const byState = byClass.get( rule.className ) ?? new Map<ComponentState, Set<string>>();
		const properties = byState.get( rule.state ) ?? new Set<string>();
		rule.declarations.forEach( ( declaration ) => properties.add( propertyOf( declaration ) ) );
		byState.set( rule.state, properties );
		byClass.set( rule.className, byState );
	}
	return byClass;
};

export type InteractionResult = {
	script: string;
	scopedCss: string[];
	rules: StyleRule[];
	stateCount: number;
};

const sameRawStyle = ( first: RawStyle | undefined, second: RawStyle | undefined ) => {
	if ( first === second ) return true;
	if ( !first || !second || first.size !== second.size ) return false;
	for ( const [ property, value ] of first ) {
		if ( second.get( property ) !== value ) return false;
	}
	return true;
};

const sameAttributes = (
	first: ReadonlyMap<string, string>,
	second: ReadonlyMap<string, string>
) => first.size === second.size
	&& [ ...first ].every( ( [ name, value ] ) => second.get( name ) === value );

const changesBetween = ( previous: InteractionSnapshot, current: InteractionSnapshot ) => {
	const changed = new Set<Element>();
	const styleChanged = new Set<Element>();
	const shown = new Set<Element>();
	const hidden = new Set<Element>();
	for ( const [ element, state ] of current.elements ) {
		const before = previous.elements.get( element );
		if ( !before ) {
			changed.add( element );
			styleChanged.add( element );
			shown.add( element );
			continue;
		}
		if (
			state.text !== before.text
			|| state.checked !== before.checked
			|| state.value !== before.value
			|| !sameAttributes( state.attributes, before.attributes )
		) {
			changed.add( element );
		}
		if (
			state.isRendered !== before.isRendered
			|| !sameRawStyle( state.style, before.style )
			|| state.pseudo.some( ( pseudo, index ) =>
				!sameRawStyle( pseudo, before.pseudo[index] )
			)
		) {
			styleChanged.add( element );
		}
	}
	for ( const element of previous.elements.keys() ) {
		if ( !current.elements.has( element ) ) {
			changed.add( element );
			hidden.add( element );
		}
	}
	return { changed, styleChanged, shown, hidden };
};

export const interactionResultOf = (
	recording: InteractionRecording,
	book: InteractionBook
): InteractionResult => {
	const { context, initialSelectors, newParts, templates } = book;
	const { root, rootClass, classOf, sandbox, readable } = context;
	const snapshots: InteractionSnapshot[] = [
		recording.initial,
		...recording.steps.map( ( { snapshot } ) => snapshot )
	];
	const baselines = new Map<Element, Baseline>();
	snapshots.forEach( ( snapshot ) =>
		snapshot.elements.forEach( ( { style, pseudo, isRendered }, element ) => {
			if ( !baselines.has( element ) ) {
				baselines.set( element, {
					style,
					pseudo,
					flags: snapshot.flags,
					isRendered
				} );
			}
		} )
	);
	const stateProperties = statePropertiesOf( context.stateRules );
	const classNameOf = ( element: Element ) =>
		classOf.get( element ) ?? newParts.get( element )?.className ?? null;
	const ignoredBetween = ( element: Element, flags: RootFlags, baseFlags: RootFlags ) => {
		const className = classNameOf( element );
		const byState = className ? stateProperties.get( className ) : undefined;
		const rootByState = stateProperties.get( rootClass );
		return new Set(
			flagStates.flatMap( ( [ flag, state ] ) =>
				flags[flag] === baseFlags[flag] ? [] : [
					...byState?.get( state ) ?? [],
					...element === root ? rootByState?.get( state ) ?? [] : []
				]
			)
		);
	};
	const fullDeclarationsOf = ( element: Element, snapshot: InteractionSnapshot ) => {
		const style = snapshot.elements.get( element )?.style;
		if ( !style ) return [];
		const parentStyle = element.parentElement
			? snapshot.elements.get( element.parentElement )?.style
			: undefined;
		return meaningfulDeclarations(
			styleFromSnapshot( style ),
			sandbox.defaultsFor( element ),
			parentStyle ? styleFromSnapshot( parentStyle ) : null,
			sandbox,
			element
		)
			.filter( ( declaration ) => isStepProperty( propertyOf( declaration ) ) )
			.map( readable );
	};
	const baseDeclarationsOf = ( element: Element ) => {
		const className = classNameOf( element );
		return new Set(
			context
				.stateRules
				.filter( ( rule ) =>
					rule.className === className && rule.state === "default" && !rule.pseudoElement
				)
				.flatMap( ( rule ) => rule.declarations )
		);
	};
	const shownDeclarationsOf = ( element: Element, snapshot: InteractionSnapshot ) => {
		const declared = baseDeclarationsOf( element );
		const full = fullDeclarationsOf( element, snapshot );
		const covered = new Set( full.map( propertyOf ) );
		const style = snapshot.elements.get( element )?.style;
		const overridden = [ ...declared ].flatMap( ( declaration ) => {
			const property = propertyOf( declaration );
			const value = style?.get( property );
			if ( covered.has( property ) || value === undefined ) return [];
			const current = readable( `${property}: ${value};` );
			return declared.has( current ) ? [] : [ current ];
		} );
		return [ ...full.filter( ( declaration ) => !declared.has( declaration ) ), ...overridden ];
	};
	const appears = ( element: Element, isRendered: boolean ) =>
		isRendered && baselines.get( element )?.isRendered === false;
	const deltasOf = ( snapshot: InteractionSnapshot ) => {
		const deltas = new Map<Element, string[]>();
		snapshot.elements.forEach( ( { style, isRendered }, element ) => {
			const baseline = baselines.get( element );
			if ( !baseline ) return;
			if ( appears( element, isRendered ) ) {
				const shown = shownDeclarationsOf( element, snapshot );
				if ( shown.length > 0 ) deltas.set( element, shown );
				return;
			}
			const ignored = ignoredBetween( element, snapshot.flags, baseline.flags );
			const parent = element === root ? null : element.parentElement;
			const parentNow = parent ? snapshot.elements.get( parent )?.style : undefined;
			const parentBefore = parent ? baselines.get( parent )?.style : undefined;
			const changed = [ ...style ].flatMap( ( [ property, value ] ) => {
				const before = baseline.style.get( property );
				if ( before === undefined || before === value ) return [];
				if ( !isStepProperty( property ) ) return [];
				if ( ignored.has( property ) ) return [];
				if (
					followsParent(
						before,
						parentBefore?.get( property ),
						value,
						parentNow?.get( property )
					)
				) {
					return [];
				}
				return [ readable( `${property}: ${value};` ) ];
			} );
			if ( changed.length > 0 ) deltas.set( element, changed );
		} );
		return deltas;
	};
	const inlineDefaults = sandbox.defaultsFor( htmlElement( "span" ) );
	const pseudoDeltasOf = ( snapshot: InteractionSnapshot ) => {
		const deltas = new Map<Element, Map<string, string[]>>();
		snapshot.elements.forEach( ( state, element ) => {
			const baseline = baselines.get( element );
			if ( !baseline ) return;
			const mainStyle = styleFromSnapshot( state.style );
			const found = new Map<string, string[]>();
			pseudoElements.forEach( ( pseudoElement, index ) => {
				const after = state.pseudo[index];
				const before = baseline.pseudo[index];
				if ( !after ) return;
				const hasAfter = hasContent( after );
				const hasBefore = before ? hasContent( before ) : false;
				if ( !hasAfter ) {
					if ( hasBefore ) found.set( pseudoElement, [ "content: none;" ] );
					return;
				}
				const declarations = meaningfulDeclarations(
					styleFromSnapshot( after ),
					inlineDefaults,
					mainStyle,
					sandbox,
					element
				)
					.filter( ( declaration ) => !declaration.startsWith( "--" ) )
					.map( readable )
					.filter( ( declaration ) => {
						const property = propertyOf( declaration );
						return property !== "content" && isStepProperty( property );
					} );
				found.set( pseudoElement, [
					`content: ${after.get( "content" ) ?? "\"\""};`,
					...declarations
				] );
			} );
			if ( found.size > 0 ) deltas.set( element, found );
		} );
		return deltas;
	};
	const looks: Look[] = snapshots.map( ( snapshot ) => ( {
		present: new Set( snapshot.elements.keys() ),
		deltas: deltasOf( snapshot ),
		pseudoDeltas: pseudoDeltasOf( snapshot ),
		elements: snapshot.elements
	} ) );
	const idOf = new Map( [ ...baselines.keys() ].map( ( element, index ) => [ element, index ] ) );
	const signatureOf = ( look: Look ) =>
		JSON.stringify(
			[ ...look.elements ].map( ( [ element, { attributes, text, checked, value } ] ) => [
				idOf.get( element ),
				[ ...attributes ],
				text,
				checked,
				value,
				look.deltas.get( element ) ?? [],
				[ ...look.pseudoDeltas.get( element ) ?? [] ]
			] )
		);
	const stateOfSignature = new Map<string, number>();
	const distinct: Look[] = [];
	const stateIndexOf = looks.map( ( look ) => {
		const signature = signatureOf( look );
		const known = stateOfSignature.get( signature );
		if ( known !== undefined ) return known;
		stateOfSignature.set( signature, distinct.length );
		distinct.push( look );
		return distinct.length - 1;
	} );
	const stateChanges: StateChanges[] = distinct.map( () => ( {
		changed: new Set(),
		styled: new Set(),
		shown: new Set(),
		hidden: new Set()
	} ) );
	for ( let index = 1; index < snapshots.length; index++ ) {
		const target = stateIndexOf[index];
		const changes = target === undefined ? undefined : stateChanges[target];
		const previous = snapshots[index - 1];
		const current = snapshots[index];
		if ( !changes || !previous || !current ) continue;
		const step = changesBetween( previous, current );
		step.changed.forEach( ( element ) => changes.changed.add( element ) );
		step.styleChanged.forEach( ( element ) => changes.styled.add( element ) );
		step.shown.forEach( ( element ) => changes.shown.add( element ) );
		step.hidden.forEach( ( element ) => changes.hidden.add( element ) );
	}

	const parts: ScriptPart[] = [ { from: "root", selector: ":scope" } ];
	const partIndex = new Map<Element, number>( [ [ root, 0 ] ] );
	const partOf = ( element: Element ) => {
		const known = partIndex.get( element );
		if ( known !== undefined ) return known;
		const initial = initialSelectors.get( element );
		const fresh = newParts.get( element );
		const part: ScriptPart | null = initial !== undefined
			? { from: "root", selector: initial }
			: fresh
			? {
				from: "template",
				template: fresh.template,
				selector: fresh.isTop ? ":scope" : `.${fresh.className}`
			}
			: null;
		if ( !part ) return null;
		parts.push( part );
		partIndex.set( element, parts.length - 1 );
		return parts.length - 1;
	};

	const tracked = [ ...baselines.keys() ];
	const presenceOf = ( element: Element ) =>
		distinct.map( ( look ) => look.present.has( element ) ).join( "" );
	const optionalElements = tracked.filter( ( element ) => {
		const presence = presenceOf( element );
		if ( !presence.includes( "false" ) ) return false;
		const parent = element.parentElement;
		return !parent
			|| element === root
			|| !baselines.has( parent )
			|| presenceOf( parent ) !== presence;
	} );

	const varying = <Value>( read: ( state: ElementState ) => Value ) =>
		tracked.filter( ( element ) => {
			const values = distinct.flatMap( ( look ) => {
				const state = look.elements.get( element );
				return state ? [ JSON.stringify( read( state ) ) ] : [];
			} );
			return new Set( values ).size > 1;
		} );
	const attributeNames = ( element: Element ) => {
		const states = distinct.flatMap( ( look ) => {
			const state = look.elements.get( element );
			return state ? [ state.attributes ] : [];
		} );
		const names = new Set( states.flatMap( ( attributes ) => [ ...attributes.keys() ] ) );
		return [ ...names ].filter( ( name ) =>
			new Set( states.map( ( attributes ) => attributes.get( name ) ?? null ) ).size > 1
		);
	};
	const withAttributes = varying( ( { attributes } ) => [ ...attributes ] );
	const withText = varying( ( { text } ) => text );
	const withChecked = varying( ( { checked } ) => checked );
	const withValue = varying( ( { value } ) => value );
	const partEntries = ( elements: Iterable<Element> ) =>
		[ ...elements ].flatMap( ( element ) => {
			const part = partOf( element );
			return part === null ? [] : [ [ element, part ] as const ];
		} );

	const states: ScriptState[] = distinct.map( ( look, index ) => {
		const changes = stateChanges[index] ?? {
			changed: new Set<Element>(),
			styled: new Set<Element>(),
			shown: new Set<Element>(),
			hidden: new Set<Element>()
		};
		const changed = partEntries( changes.changed );
		return {
			attributes: changed.flatMap( ( [ element, part ] ) => {
				if ( !withAttributes.includes( element ) ) return [];
				const state = look.elements.get( element );
				if ( !state ) return [];
				return attributeNames( element ).map( (
					name
				): [ number, string, string | null ] => [
					part,
					name,
					state.attributes.get( name ) ?? null
				] );
			} ),
			texts: changed.flatMap( ( [ element, part ] ): [ number, string ][] => {
				if ( !withText.includes( element ) ) return [];
				const text = look.elements.get( element )?.text;
				return text === null || text === undefined ? [] : [ [ part, text ] ];
			} ),
			checked: changed.flatMap( ( [ element, part ] ): [ number, boolean ][] => {
				if ( !withChecked.includes( element ) ) return [];
				const checked = look.elements.get( element )?.checked;
				return checked === null || checked === undefined ? [] : [ [ part, checked ] ];
			} ),
			values: changed.flatMap( ( [ element, part ] ): [ number, string ][] => {
				if ( !withValue.includes( element ) ) return [];
				const value = look.elements.get( element )?.value;
				return value === null || value === undefined ? [] : [ [ part, value ] ];
			} ),
			shown: [ ...changes.shown ].flatMap( ( element ) => {
				if ( !optionalElements.includes( element ) || !look.elements.has( element ) ) {
					return [];
				}
				const part = partOf( element );
				return part === null ? [] : [ part ];
			} ),
			hidden: [ ...changes.hidden ].flatMap( ( element ) => {
				if ( !optionalElements.includes( element ) || look.elements.has( element ) ) {
					return [];
				}
				const part = partOf( element );
				return part === null ? [] : [ part ];
			} ),
			styled: partEntries( changes.styled ).map( ( [ , part ] ) => part )
		};
	} );

	const triggerKeys = new Map<
		string,
		{ type: InteractionTriggerType; part: number; key: string | null; depth: number }
	>();
	const recorded: RecordedTransition[] = recording.steps.flatMap( ( { trigger }, index ) => {
		const part = partOf( trigger.target );
		if ( part === null ) return [];
		const key = `${trigger.type}|${part}|${trigger.key ?? ""}`;
		triggerKeys.set( key, {
			type: trigger.type,
			part,
			key: trigger.key,
			depth: trigger.depth
		} );
		return [ { trigger: key, to: stateIndexOf[index + 1] ?? 0 } ];
	} );
	const transitions = transitionsOf( recorded, distinct.length );
	const triggers: ScriptTrigger[] = [ ...transitions ]
		.flatMap( ( [ key, { next, fallback } ] ) => {
			const trigger = triggerKeys.get( key );
			return trigger ? [ { ...trigger, next, fallback } ] : [];
		} )
		.sort( ( a, b ) => b.depth - a.depth )
		.map( ( { depth: _depth, ...trigger } ) => trigger );

	const optional = optionalElements.flatMap( ( element ) => {
		const part = partOf( element );
		return part === null ? [] : [ part ];
	} );
	const placements = templates.flatMap( (
		{ top, parent, before }
	): [ number, number, number | null ][] => {
		if ( !optionalElements.includes( top ) || !parent ) return [];
		const part = partOf( top );
		const parentPart = partOf( parent );
		if ( part === null || parentPart === null ) return [];
		return [ [ part, parentPart, before ? partOf( before ) : null ] ];
	} );

	const cssSelectorOf = ( element: Element ) => {
		const className = classNameOf( element );
		if ( className ) return `.${className}`;
		const selector = initialSelectors.get( element );
		return selector ? selector.replace( /^:scope/, "&" ) : null;
	};
	const scopedCss = distinct.flatMap( ( look, index ) => {
		if ( index === 0 ) return [];
		const blocks: string[] = [];
		const rootDeclarations = look.deltas.get( root ) ?? [];
		if ( rootDeclarations.length > 0 ) {
			blocks.push( nestedBlock( `&[data-step="${index}"]`, rootDeclarations ) );
		}
		for (
			const [ pseudoElement, declarations ] of look.pseudoDeltas.get( root )
				?? new Map<string, string[]>()
		) {
			if ( declarations.length > 0 ) {
				blocks.push(
					nestedBlock( `&[data-step="${index}"]${pseudoElement}`, declarations )
				);
			}
		}
		const changes = stateChanges[index];
		for ( const element of changes?.styled ?? [] ) {
			if ( element === root ) continue;
			const selector = cssSelectorOf( element );
			if ( !selector ) continue;
			const base = `${selector}[data-step="${index}"]`;
			const declarations = look.deltas.get( element ) ?? [];
			if ( declarations.length > 0 ) blocks.push( nestedBlock( base, declarations ) );
			for (
				const [ pseudoElement, pseudoDeclarations ] of look.pseudoDeltas.get( element )
					?? new Map<string, string[]>()
			) {
				if ( pseudoDeclarations.length > 0 ) {
					blocks.push( nestedBlock( `${base}${pseudoElement}`, pseudoDeclarations ) );
				}
			}
		}
		return blocks;
	} );

	return {
		script: writeInteractionScript( {
			rootSelector: `.${rootClass}`,
			templates: templates.map( ( { html } ) => html ),
			parts,
			placements,
			optional,
			states,
			triggers
		} ),
		scopedCss,
		rules: book.rules,
		stateCount: distinct.length
	};
};

export const withInteraction = (
	{ isRecordingInteraction: _recording, ...capture }: ComponentCapture,
	result: InteractionResult
): ComponentCapture => {
	const unoptimized = capture.unoptimized;
	if ( !unoptimized || !result.script ) return capture;
	const version = {
		...unoptimized,
		rules: [ ...unoptimized.rules, ...result.rules ],
		scopedCss: [ ...unoptimized.scopedCss, ...result.scopedCss ]
	};
	return {
		...capture,
		unoptimized: {
			...version,
			code: {
				...version.code,
				css: cleanCssOf( { ...capture, ...version } ),
				js: [ version.code.js, result.script ].filter( Boolean ).join( "\n\n" )
			}
		}
	};
};
