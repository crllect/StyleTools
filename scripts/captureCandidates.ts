export type CandidateKind = "control" | "card";

export type PickedCandidate = { kind: CandidateKind; label: string };

export type Picked = { found: number; candidates: PickedCandidate[] };

export type Box = { left: number; top: number; width: number; height: number };

export type Aim =
	| { skipped: string }
	| Box & {
		x: number;
		y: number;
		steps: number;
		usedCover: string | null;
	};

type PickOptions = { maxControls: number; maxCards: number };

type AimOptions = { index: number; scrollSettleMs: number };

type CandidateTools = {
	pick: ( options: PickOptions ) => Picked;
	aim: ( options: AimOptions ) => Promise<Aim>;
	boxOf: ( index: number ) => Box | null;
	releaseCovers: () => void;
};

type ToolsHost = { captureScoreTools?: CandidateTools };

type ExtensionGlobals = {
	chrome?: { dom?: { openOrClosedShadowRoot?: ( element: HTMLElement ) => ShadowRoot | null } };
};

const installCandidateTools = (): CandidateTools => {
	const host = window as unknown as ToolsHost;
	if ( host.captureScoreTools ) return host.captureScoreTools;

	const ownTag = "style-tools";
	const coverAttribute = "data-capture-score-cover";
	const transparent = "rgba(0, 0, 0, 0)";
	const gridSize = 5;
	const coverTolerance = 1;
	const controlSelector =
		"button, a[href], summary, input, select, textarea, [role=button], [role=tab], [role=switch], [role=checkbox]";
	const cardSelector = "div, article, li, section, aside";
	const componentSelector =
		"button, a[href], summary, label, input, select, textarea, [role=button], [role=link], [role=tab], [role=menuitem], [role=checkbox], [role=switch], [role=option]";
	const textWrapperTags = [ "span", "strong", "em", "b", "i", "small", "code", "mark" ];
	const mediaSelector = "img, picture, video, canvas, svg, iframe, object, embed";

	type Scope = Document | ShadowRoot;
	type Cover = { root: Scope; sheet: CSSStyleSheet; elements: Element[] };
	type Point = { x: number; y: number };
	type Aimed = { skipped: string } | { point: Point; usedCover: string | null };

	let candidates: Element[] = [];
	let covers: Cover[] = [];

	const shadowOf = ( element: Element ): ShadowRoot | null => {
		if ( element.localName === ownTag ) return null;
		try {
			const opened = ( globalThis as ExtensionGlobals ).chrome?.dom?.openOrClosedShadowRoot?.(
				element as HTMLElement
			);
			return opened ?? element.shadowRoot;
		} catch {
			return element.shadowRoot;
		}
	};

	const scopes = () => {
		const found: Scope[] = [ document ];
		for ( let index = 0; index < found.length; index++ ) {
			for ( const element of found[index]?.querySelectorAll( "*" ) ?? [] ) {
				const shadow = shadowOf( element );
				if ( shadow ) found.push( shadow );
			}
		}
		return found;
	};

	const deepQuery = ( selector: string ) =>
		scopes().flatMap( ( scope ) =>
			[ ...scope.querySelectorAll( selector ) ].filter( ( element ) =>
				element.localName !== ownTag
			)
		);

	const parentAcrossShadows = ( element: Element ): Element | null => {
		if ( element.parentElement ) return element.parentElement;
		const root = element.getRootNode();
		return root instanceof ShadowRoot ? root.host : null;
	};

	const isWithin = ( ancestor: Element, element: Element ) => {
		for (
			let current: Element | null = element;
			current;
			current = parentAcrossShadows( current )
		) {
			if ( current === ancestor ) return true;
		}
		return false;
	};

	const isShown = ( element: Element ) => {
		const box = element.getBoundingClientRect();
		const style = getComputedStyle( element );
		return box.width >= 24
			&& box.height >= 16
			&& style.visibility === "visible"
			&& Number( style.opacity ) > 0.5;
	};

	const hasSurface = ( element: Element ) => {
		const style = getComputedStyle( element );
		return style.backgroundColor !== transparent
			|| style.backgroundImage !== "none"
			|| ( parseFloat( style.borderTopWidth ) > 0 && style.borderTopStyle !== "none" )
			|| style.boxShadow !== "none";
	};

	const sizeBetween = (
		element: Element,
		minimum: { width: number; height: number },
		maximum: { width: number; height: number }
	) => {
		const { width, height } = element.getBoundingClientRect();
		return width >= minimum.width
			&& height >= minimum.height
			&& width <= maximum.width
			&& height <= maximum.height;
	};

	const hasMedia = ( element: Element ) =>
		element.matches( "iframe, video, canvas" )
		|| element.querySelector( "iframe, video, canvas" ) !== null;

	const spread = <Item>( list: Item[], count: number ) =>
		list.length <= count ? list : Array.from(
			{ length: count },
			( _, index ) => list[Math.floor( index * list.length / count )] as Item
		);

	const nameOf = ( element: Element ) => {
		const classes = [ ...element.classList ].slice( 0, 2 ).map( ( name ) => `.${name}` ).join(
			""
		);
		return `${element.localName}${element.id ? `#${element.id}` : ""}${classes}`;
	};

	const labelOf = ( element: Element ) => {
		const text = ( element.textContent ?? "" ).replace( /\s+/g, " " ).trim().slice( 0, 32 );
		return `${nameOf( element )}${text ? ` ${JSON.stringify( text )}` : ""}`;
	};

	const pick = ( { maxControls, maxCards }: PickOptions ) => {
		const controls = deepQuery( controlSelector ).filter( ( element ) =>
			isShown( element )
			&& hasSurface( element )
			&& !hasMedia( element )
			&& sizeBetween( element, { width: 24, height: 16 }, { width: 600, height: 200 } )
		);
		const cards = deepQuery( cardSelector ).filter( ( element ) =>
			isShown( element )
			&& hasSurface( element )
			&& !hasMedia( element )
			&& element.childElementCount >= 2
			&& sizeBetween( element, { width: 160, height: 80 }, { width: 900, height: 600 } )
		);
		const picked = [
			...spread( controls, maxControls ).map( ( element ) => ( {
				element,
				kind: "control" as const
			} ) ),
			...spread( cards, maxCards ).map( ( element ) => ( {
				element,
				kind: "card" as const
			} ) )
		];
		candidates = picked.map( ( { element } ) => element );
		return {
			found: controls.length + cards.length,
			candidates: picked.map( ( { element, kind } ) => ( {
				kind,
				label: labelOf( element )
			} ) )
		};
	};

	const isPlainTextWrapper = ( element: Element ) => {
		if ( !textWrapperTags.includes( element.localName ) ) return false;
		const style = getComputedStyle( element );
		return style.backgroundColor === transparent
			&& style.borderTopStyle === "none"
			&& parseFloat( style.paddingLeft ) === 0
			&& parseFloat( style.paddingTop ) === 0;
	};

	const outermostSvgOf = ( element: Element ) => {
		let svg: Element | null = element.closest( "svg" );
		while ( svg?.parentElement?.closest( "svg" ) ) svg = svg.parentElement.closest( "svg" );
		return svg;
	};

	const promote = ( element: Element ) => {
		const component = element.closest( componentSelector );
		if ( component ) return component;
		if ( element instanceof SVGElement ) return outermostSvgOf( element ) ?? element;
		const parent = parentAcrossShadows( element );
		return isPlainTextWrapper( element ) && parent && parent.localName !== "body"
			? parent
			: element;
	};

	const stackAt = ( x: number, y: number ) => {
		const stack: Element[] = [];
		const visit = ( scope: Scope ) => {
			for ( const element of scope.elementsFromPoint( x, y ) ) {
				if ( element.localName === ownTag || stack.includes( element ) ) continue;
				if ( scope !== document && element.getRootNode() !== scope ) continue;
				const shadow = shadowOf( element );
				if ( shadow && shadow !== scope ) visit( shadow );
				stack.push( element );
			}
		};
		visit( document );
		return stack;
	};

	const deepHitAt = ( x: number, y: number ) => {
		let scope: Scope = document;
		let hit: Element | null = null;
		for ( ;; ) {
			const found = scope.elementsFromPoint( x, y ).find( ( element ) =>
				element.localName !== ownTag
			);
			if ( !found || found === hit ) return hit;
			hit = found;
			const shadow = shadowOf( found );
			if ( !shadow ) return hit;
			scope = shadow;
		}
	};

	const gridPoints = ( box: DOMRect ) => [
		{ x: box.left + box.width / 2, y: box.top + box.height / 2 },
		...Array.from( { length: gridSize * gridSize }, ( _, index ) => ( {
			x: box.left + box.width * ( ( index % gridSize ) + 0.5 ) / gridSize,
			y: box.top + box.height * ( Math.floor( index / gridSize ) + 0.5 ) / gridSize
		} ) )
	];

	const reachablePoint = ( element: Element, box: DOMRect ) =>
		gridPoints( box ).find( ( { x, y } ) => {
			const hit = deepHitAt( x, y );
			return hit !== null && isWithin( element, hit ) && isWithin( element, promote( hit ) );
		} ) ?? null;

	const hasOwnText = ( element: Element ) =>
		[ ...element.childNodes ].some( ( child ) =>
			child.nodeType === Node.TEXT_NODE && ( child.textContent ?? "" ).trim() !== ""
		);

	const generatesContent = ( element: Element ) =>
		[ "::before", "::after" ].some( ( pseudoElement ) =>
			![ "none", "normal" ].includes( getComputedStyle( element, pseudoElement ).content )
		);

	const hasBorder = ( style: CSSStyleDeclaration ) =>
		[ "top", "right", "bottom", "left" ].some( ( side ) =>
			parseFloat( style.getPropertyValue( `border-${side}-width` ) ) > 0
			&& style.getPropertyValue( `border-${side}-style` ) !== "none"
		);

	const paintsNothing = ( element: Element ) => {
		const style = getComputedStyle( element );
		if ( Number( style.opacity ) === 0 ) return true;
		return style.backgroundColor === transparent
			&& style.backgroundImage === "none"
			&& style.boxShadow === "none"
			&& style.backdropFilter === "none"
			&& !hasBorder( style )
			&& !hasOwnText( element )
			&& !generatesContent( element )
			&& !element.matches( mediaSelector );
	};

	const coversFully = ( cover: Element, box: DOMRect ) => {
		const covering = cover.getBoundingClientRect();
		return covering.left <= box.left + coverTolerance
			&& covering.top <= box.top + coverTolerance
			&& covering.right >= box.right - coverTolerance
			&& covering.bottom >= box.bottom - coverTolerance;
	};

	const coversOver = ( element: Element, point: Point ) => {
		const stack = stackAt( point.x, point.y );
		const first = stack.findIndex( ( found ) => isWithin( element, found ) );
		return first < 0
			? null
			: stack.slice( 0, first ).filter( ( found ) => !isWithin( found, element ) );
	};

	const scopeOf = ( element: Element ): Scope => {
		const root = element.getRootNode();
		return root instanceof ShadowRoot ? root : document;
	};

	const letPointerThrough = ( elements: Element[] ) => {
		const byScope = new Map<Scope, Element[]>();
		elements.forEach( ( element ) =>
			byScope.set( scopeOf( element ), [
				...byScope.get( scopeOf( element ) ) ?? [],
				element
			] )
		);
		for ( const [ root, held ] of byScope ) {
			const sheet = new CSSStyleSheet();
			sheet.replaceSync( `[${coverAttribute}] { pointer-events: none !important; }` );
			held.forEach( ( element ) => element.setAttribute( coverAttribute, "" ) );
			root.adoptedStyleSheets = [ ...root.adoptedStyleSheets, sheet ];
			covers.push( { root, sheet, elements: held } );
		}
	};

	const releaseCovers = () => {
		for ( const { root, sheet, elements } of covers ) {
			root.adoptedStyleSheets = root.adoptedStyleSheets.filter( ( adopted ) =>
				adopted !== sheet
			);
			elements.forEach( ( element ) => element.removeAttribute( coverAttribute ) );
		}
		covers = [];
	};

	const fitsViewport = ( box: DOMRect ) =>
		box.top >= 0 && box.left >= 0 && box.bottom <= innerHeight && box.right <= innerWidth;

	const settle = ( milliseconds: number ) =>
		new Promise( ( resolve ) => setTimeout( resolve, milliseconds ) );

	const aimPoint = ( element: Element, box: DOMRect ): Aimed => {
		const reachable = reachablePoint( element, box );
		if ( reachable ) return { point: reachable, usedCover: null };
		if ( getComputedStyle( element ).pointerEvents === "none" ) {
			return { skipped: "has pointer-events: none" };
		}
		const center = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
		const over = coversOver( element, center );
		if ( !over || over.length === 0 ) return { skipped: "covered by another element" };
		const painting = over.find( ( cover ) =>
			!paintsNothing( cover ) || !coversFully( cover, box )
		);
		if ( painting ) return { skipped: `covered by ${nameOf( painting )}` };
		letPointerThrough( over );
		const through = reachablePoint( element, box );
		return through
			? { point: through, usedCover: over.map( nameOf ).join( ", " ) }
			: { skipped: "covered by another element" };
	};

	const aim = async ( { index, scrollSettleMs }: AimOptions ): Promise<Aim> => {
		releaseCovers();
		const element = candidates[index];
		if ( !element?.isConnected ) return { skipped: "gone from the page" };
		element.scrollIntoView( { block: "center", inline: "center" } );
		await settle( scrollSettleMs );
		const box = element.getBoundingClientRect();
		if ( !fitsViewport( box ) ) return { skipped: "doesn't fit the viewport" };
		const aimed = aimPoint( element, box );
		if ( "skipped" in aimed ) return { skipped: aimed.skipped };
		const hit = deepHitAt( aimed.point.x, aimed.point.y );
		if ( !hit ) return { skipped: "covered by another element" };
		let steps = 0;
		for (
			let node: Element | null = promote( hit );
			node && node !== element;
			node = parentAcrossShadows( node )
		) {
			steps++;
		}
		return {
			x: aimed.point.x,
			y: aimed.point.y,
			left: box.left,
			top: box.top,
			width: box.width,
			height: box.height,
			steps,
			usedCover: aimed.usedCover
		};
	};

	const boxOf = ( index: number ) => {
		const box = candidates[index]?.getBoundingClientRect();
		return box ? { left: box.left, top: box.top, width: box.width, height: box.height } : null;
	};

	const tools = { pick, aim, boxOf, releaseCovers };
	host.captureScoreTools = tools;
	return tools;
};

const toolsSource = installCandidateTools.toString();

const callOf = ( call: string ) => `( ${toolsSource} )().${call}`;

export const pickCall = ( maxControls: number, maxCards: number ) =>
	callOf( `pick( ${JSON.stringify( { maxControls, maxCards } )} )` );

export const aimCall = ( index: number, scrollSettleMs: number ) =>
	callOf( `aim( ${JSON.stringify( { index, scrollSettleMs } )} )` );

export const boxCall = ( index: number ) => callOf( `boxOf( ${index} )` );

export const releaseCoversCall = () => callOf( "releaseCovers()" );
