import type { ColorFormat, Preferences } from "../../shared/preferences";
import { defaultPreferences, effectiveColorFormat, loadPreferences, watchPreferences } from "../../shared/preferences";
import { createElement } from "../../ui/dom";
import { capturePageKeys, pageElementAt } from "../input/pageInput";
import { lockPointer } from "../input/pointerCapture";
import type { Point } from "../overlay/geometry";
import type { Shield } from "../overlay/shield";
import { formatColor } from "./colorFormat";
import { rgbOfHex } from "./cssColor";
import { createLiveSampler, isLiveSource } from "./liveSample";
import { isMovingSurface } from "./movingSurfaces";
import type { PixelSource } from "./pixels";

type LoupeOptions = {
	host: HTMLElement;
	shadowRoot: ShadowRoot;
	shield: Shield;
	pixels: PixelSource;
	holdsPixels: () => boolean;
	onPicked: ( hex: string ) => void;
	onStatus: ( text: string ) => void;
};

type Grid = (string | null)[][];

const loupeLook = {
	surface: "#15161b",
	line: "#262830",
	edge: "#353845",
	text: "#e6e8ee",
	centerOuter: "#0d0e11",
	centerInner: "#ffffff",
	gridLine: "rgb(0 0 0 / 0.12)",
	empty: "#000000",
	font: "ui-monospace, SFMono-Regular, Menlo, monospace",
	textSize: 11,
	swatchLeft: 12,
	swatchSize: 12,
	textLeft: 32,
	minimumSwatchWidth: 90,
	textInset: 4
};

const gap = 24;
const border = 1;
const labelRoom = 26;
const maxLabels = 500;
const pixelMaxAgeMs = 5000;
const movingRefreshMs = 700;
const scrollSettleMs = 300;
const largeNudgePixels = 10;

const nudgeByKey: Record<string, Point> = {
	ArrowLeft: { x: -1, y: 0 },
	ArrowRight: { x: 1, y: 0 },
	ArrowUp: { x: 0, y: -1 },
	ArrowDown: { x: 0, y: 1 }
};

const placeLoupe = ( pointer: Point, width: number, height: number ) => ( {
	left: pointer.x + gap + width > window.innerWidth ? pointer.x - gap - width : pointer.x + gap,
	top: pointer.y + gap + height > window.innerHeight ? pointer.y - gap - height : pointer.y + gap
} );

const mergeGrids = ( live: Grid | null, snapshot: Grid | null ): Grid | null => {
	if ( !live ) return snapshot;
	return live.map( ( row, rowIndex ) =>
		row.map( ( hex, columnIndex ) => hex ?? snapshot?.[rowIndex]?.[columnIndex] ?? null )
	);
};

const fillRing = (
	context: CanvasRenderingContext2D,
	left: number,
	top: number,
	size: number,
	thickness: number,
	color: string
) => {
	context.fillStyle = color;
	context.fillRect( left, top, size, thickness );
	context.fillRect( left, top + size - thickness, size, thickness );
	context.fillRect( left, top, thickness, size );
	context.fillRect( left + size - thickness, top, thickness, size );
};

export const createLoupeMode = (
	{ host, shadowRoot, shield, pixels, holdsPixels, onPicked, onStatus }: LoupeOptions
) => {
	const canvas = createElement( "canvas", { class: "loupe", "aria-hidden": "true" } );
	const context = canvas.getContext( "2d" );
	const sampler = createLiveSampler();
	let pointer: Point | null = null;
	let mouse: Point | null = null;
	const marker = createElement( "div", { class: "loupeMarker", "aria-hidden": "true" } );
	marker.hidden = true;
	let grid: Grid | null = null;
	let frame: number | null = null;
	let scrollTimer: ReturnType<typeof setTimeout> | undefined;
	let lastRefreshAt = 0;
	let release = () => {};
	let radius = 0;
	let cellSize = 0;
	let preciseSpeed = 0;
	let loupeSize = 0;
	canvas.hidden = true;

	const centerOf = ( cells: Grid | null ) => cells?.[radius]?.[radius] ?? null;

	const refreshMovingPixels = () => {
		if ( Date.now() - lastRefreshAt <= movingRefreshMs ) return;
		lastRefreshAt = Date.now();
		void pixels.refresh().then( () => requestRender() );
	};

	const sampleAt = ( point: Point ): Grid | null => {
		const element = pageElementAt( host, point.x, point.y );
		const live = isLiveSource( element ) ? sampler.sample( element, point, radius ) : null;
		const needsFreshPixels = ( isMovingSurface( element ) && !live && !holdsPixels() )
			|| !pixels.hasSnapshot();
		if ( needsFreshPixels ) refreshMovingPixels();
		const cells = mergeGrids( live, pixels.gridAround( point, radius ) );
		if ( cells && !centerOf( cells ) ) refreshMovingPixels();
		return cells;
	};

	const deviceScale = () => window.devicePixelRatio || 1;

	const fitCanvas = ( width: number, height: number, scale: number ) => {
		canvas.style.width = `${width}px`;
		canvas.style.height = `${height}px`;
		const backingWidth = Math.round( width * scale );
		const backingHeight = Math.round( height * scale );
		if ( canvas.width !== backingWidth ) canvas.width = backingWidth;
		if ( canvas.height !== backingHeight ) canvas.height = backingHeight;
	};

	const drawGrid = ( drawing: CanvasRenderingContext2D, cells: Grid, scale: number ) => {
		const device = ( value: number ) => Math.round( value * scale );
		const hairline = Math.max( 1, Math.round( scale ) );
		cells.forEach( ( row, rowIndex ) =>
			row.forEach( ( hex, columnIndex ) => {
				const left = device( columnIndex * cellSize );
				const top = device( rowIndex * cellSize );
				drawing.fillStyle = hex ?? loupeLook.empty;
				drawing.fillRect(
					left,
					top,
					device( ( columnIndex + 1 ) * cellSize ) - left,
					device( ( rowIndex + 1 ) * cellSize ) - top
				);
			} )
		);
		drawing.fillStyle = loupeLook.gridLine;
		const size = device( loupeSize );
		for ( let line = 1; line < cells.length; line++ ) {
			drawing.fillRect( device( line * cellSize ), 0, hairline, size );
			drawing.fillRect( 0, device( line * cellSize ), size, hairline );
		}
		const centerStart = device( radius * cellSize );
		const centerSize = device( ( radius + 1 ) * cellSize ) - centerStart;
		fillRing(
			drawing,
			centerStart - hairline,
			centerStart - hairline,
			centerSize + hairline * 2,
			hairline,
			loupeLook.centerOuter
		);
		fillRing( drawing, centerStart, centerStart, centerSize, hairline, loupeLook.centerInner );
	};

	let preferredFormat: ColorFormat = defaultPreferences.colorFormat;
	let formatOverride: ColorFormat | null = null;
	const format = () => effectiveColorFormat( preferredFormat, formatOverride );
	const labels = new Map<string, string>();
	const labelOf = ( hex: string ) => {
		const current = format();
		if ( current === "hex" ) return hex;
		const key = `${current} ${hex}`;
		const known = labels.get( key );
		if ( known !== undefined ) return known || hex;
		if ( labels.size > maxLabels ) labels.clear();
		labels.set( key, "" );
		void formatColor( rgbOfHex( hex ), current ).then( ( text ) => {
			labels.set( key, text );
			requestRender();
		} );
		return hex;
	};

	const drawFooter = ( drawing: CanvasRenderingContext2D, hex: string, scale: number ) => {
		const device = ( value: number ) => Math.round( value * scale );
		const top = device( loupeSize );
		const width = device( loupeSize );
		const height = device( loupeSize + labelRoom ) - top;
		const hairline = Math.max( 1, Math.round( scale ) );
		const middle = top + hairline + ( height - hairline ) / 2;
		drawing.fillStyle = loupeLook.surface;
		drawing.fillRect( 0, top, width, height );
		drawing.fillStyle = loupeLook.line;
		drawing.fillRect( 0, top, width, hairline );
		const showsSwatch = loupeSize >= loupeLook.minimumSwatchWidth;
		if ( showsSwatch ) {
			const swatchSize = device( loupeLook.swatchSize );
			const swatchLeft = device( loupeLook.swatchLeft );
			const swatchTop = Math.round( middle - swatchSize / 2 );
			drawing.fillStyle = loupeLook.edge;
			drawing.fillRect( swatchLeft, swatchTop, swatchSize, swatchSize );
			drawing.fillStyle = hex;
			drawing.fillRect(
				swatchLeft + hairline,
				swatchTop + hairline,
				swatchSize - hairline * 2,
				swatchSize - hairline * 2
			);
		}
		const textLeft = showsSwatch ? device( loupeLook.textLeft ) : 0;
		const room = width - textLeft - device( loupeLook.textInset ) * ( showsSwatch ? 1 : 2 );
		drawing.font = `${loupeLook.textSize * scale}px ${loupeLook.font}`;
		const label = labelOf( hex );
		const natural = drawing.measureText( label ).width;
		const textSize = natural > room
			? loupeLook.textSize * scale * room / natural
			: loupeLook.textSize * scale;
		drawing.font = `${textSize}px ${loupeLook.font}`;
		const metrics = drawing.measureText( label );
		const inkMiddle = ( metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent )
			/ 2;
		drawing.fillStyle = loupeLook.text;
		drawing.textBaseline = "alphabetic";
		drawing.textAlign = "left";
		drawing.fillText(
			label,
			showsSwatch ? textLeft : Math.round( ( width - metrics.width ) / 2 ),
			Math.round( middle + inkMiddle )
		);
	};

	const pixelCenter = ( { x, y }: Point ): Point => {
		const scale = pixels.scale();
		return {
			x: ( Math.floor( x * scale ) + 0.5 ) / scale,
			y: ( Math.floor( y * scale ) + 0.5 ) / scale
		};
	};

	const placeMarker = ( point: Point ) => {
		const center = pixelCenter( point );
		marker.style.left = `${center.x}px`;
		marker.style.top = `${center.y}px`;
	};

	const showLoupe = ( drawing: CanvasRenderingContext2D, cells: Grid, hex: string ) => {
		const scale = deviceScale();
		const height = loupeSize + labelRoom;
		fitCanvas( loupeSize, height, scale );
		drawing.setTransform( 1, 0, 0, 1, 0, 0 );
		drawing.clearRect( 0, 0, canvas.width, canvas.height );
		drawGrid( drawing, cells, scale );
		drawFooter( drawing, hex, scale );
	};

	const isLocked = () => shadowRoot.pointerLockElement === shield.element;

	const dismiss = () => {
		pointer = null;
		mouse = null;
		grid = null;
		canvas.hidden = true;
		marker.hidden = true;
		if ( frame !== null ) cancelAnimationFrame( frame );
		frame = null;
		if ( isLocked() ) document.exitPointerLock();
	};

	const render = () => {
		frame = null;
		if ( !pointer || !context ) return;
		grid = sampleAt( pointer );
		const hex = centerOf( grid );
		if ( !grid || !hex ) {
			canvas.hidden = true;
		} else {
			showLoupe( context, grid, hex );
			placeMarker( pointer );
			const { left, top } = placeLoupe(
				pointer,
				loupeSize + border * 2,
				loupeSize + labelRoom + border * 2
			);
			canvas.style.left = `${left}px`;
			canvas.style.top = `${top}px`;
			canvas.hidden = false;
		}
		const element = pageElementAt( host, pointer.x, pointer.y );
		if ( isMovingSurface( element ) ) frame = requestAnimationFrame( render );
	};

	const requestRender = () => {
		if ( frame === null ) frame = requestAnimationFrame( render );
	};

	const apply = ( preferences: Preferences ) => {
		preferredFormat = preferences.colorFormat;
		radius = preferences.loupeRadius;
		cellSize = preferences.loupeZoom;
		preciseSpeed = preferences.shiftPrecision;
		loupeSize = ( radius * 2 + 1 ) * cellSize;
		grid = null;
		if ( pointer ) requestRender();
	};
	apply( defaultPreferences );
	void loadPreferences().then( apply );
	watchPreferences( apply );

	const pick = () => {
		const hex = centerOf( pointer ? sampleAt( pointer ) : grid );
		if ( hex ) {
			onPicked( hex );
			return;
		}
		void pixels.refresh().then( () => {
			const next = centerOf( pointer ? sampleAt( pointer ) : grid );
			if ( next ) onPicked( next );
		} );
	};

	const setFormat = ( override: ColorFormat | null ) => {
		formatOverride = override;
		requestRender();
	};

	const setPrecise = ( precise: boolean ) => {
		marker.hidden = !precise;
		shield.element.style.cursor = "crosshair";
	};

	const clampToView = ( point: Point ) => {
		const half = 0.5 / pixels.scale();
		return {
			x: Math.max( half, Math.min( window.innerWidth - half, point.x ) ),
			y: Math.max( half, Math.min( window.innerHeight - half, point.y ) )
		};
	};

	const handleKey = ( event: KeyboardEvent ) => {
		if ( event.key === "Enter" ) {
			pick();
			return true;
		}
		const nudge = nudgeByKey[event.key];
		if ( !nudge ) return false;
		const step = ( event.shiftKey ? largeNudgePixels : 1 ) / pixels.scale();
		const from = pixelCenter(
			pointer ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 }
		);
		pointer = clampToView( { x: from.x + nudge.x * step, y: from.y + nudge.y * step } );
		setPrecise( true );
		requestRender();
		return true;
	};

	const follow = ( event: PointerEvent | MouseEvent ) => {
		const next = { x: event.clientX, y: event.clientY };
		if ( isLocked() && pointer ) {
			pointer = clampToView( {
				x: pointer.x + event.movementX * preciseSpeed,
				y: pointer.y + event.movementY * preciseSpeed
			} );
			setPrecise( true );
			return;
		}
		if ( event.shiftKey && pointer && mouse ) {
			pointer = {
				x: pointer.x + ( next.x - mouse.x ) * preciseSpeed,
				y: pointer.y + ( next.y - mouse.y ) * preciseSpeed
			};
			setPrecise( true );
		} else {
			pointer = next;
			setPrecise( false );
		}
		mouse = next;
	};

	const refresh = async () => {
		if ( pixels.isFresh( pixelMaxAgeMs ) ) return;
		onStatus( "Reading pixels" );
		await pixels.refresh();
		requestRender();
	};

	const onScroll = ( event: Event ) => {
		if ( event.target !== document ) pixels.invalidate();
		clearTimeout( scrollTimer );
		scrollTimer = setTimeout( () => void refresh(), scrollSettleMs );
	};

	const onResize = () => {
		pixels.forget();
		if ( pointer ) requestRender();
	};

	const holdPointer = ( event: KeyboardEvent ) => {
		if ( event.key !== "Shift" || event.repeat || isLocked() || !pointer ) return;
		lockPointer( shield.element );
	};

	const freePointer = ( event: KeyboardEvent ) => {
		if ( event.key !== "Shift" || !isLocked() ) return;
		document.exitPointerLock();
		mouse = null;
	};

	const stop = () => {
		dismiss();
		release();
		release = () => {};
	};

	const start = () => {
		stop();
		if ( !canvas.isConnected ) shadowRoot.append( canvas, marker );
		const hide = () => {
			dismiss();
			shield.element.style.cursor = "crosshair";
		};
		const releasePointer = shield.capture( {
			onMove: ( event ) => {
				follow( event );
				requestRender();
			},
			onClick: ( event ) => {
				if ( !pointer ) follow( event );
				pick();
			},
			onLeave: () => {
				if ( !isLocked() ) hide();
			}
		} );
		const releaseKeys = capturePageKeys( { host, shadowRoot }, handleKey );
		const passThroughWatch = new MutationObserver( () => {
			if ( shield.element.hidden ) hide();
		} );
		passThroughWatch.observe( shield.element, {
			attributes: true,
			attributeFilter: [ "hidden" ]
		} );
		const scrollOptions = { capture: true, passive: true };
		shield.element.style.cursor = "crosshair";
		window.addEventListener( "scroll", onScroll, scrollOptions );
		window.addEventListener( "resize", onResize );
		window.addEventListener( "keydown", holdPointer, true );
		window.addEventListener( "keyup", freePointer, true );
		window.addEventListener( "blur", hide );
		release = () => {
			window.removeEventListener( "keydown", holdPointer, true );
			window.removeEventListener( "keyup", freePointer, true );
			window.removeEventListener( "blur", hide );
			passThroughWatch.disconnect();
			releasePointer();
			releaseKeys();
			clearTimeout( scrollTimer );
			window.removeEventListener( "scroll", onScroll, scrollOptions );
			window.removeEventListener( "resize", onResize );
			shield.element.style.cursor = "";
		};
		void refresh();
	};

	return { start, stop, setFormat };
};
