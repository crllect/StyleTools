import type { Point } from "../overlay/geometry";
import type { ToolContext } from "../tool";
import { pageTargetAt } from "./pageInput";

type PickerHandlers = {
	onHover: ( element: Element | null, point: Point ) => void;
	onPick: ( element: Element | null, point: Point ) => void;
	onLeave?: () => void;
};

const pointOf = ( event: PointerEvent ): Point => ( { x: event.clientX, y: event.clientY } );

export const startPicking = (
	{ host, shield }: Pick<ToolContext, "host" | "shield">,
	{ onHover, onPick, onLeave }: PickerHandlers
) => shield.capture( {
	onMove: ( event ) =>
		onHover( pageTargetAt( host, event.clientX, event.clientY ), pointOf( event ) ),
	onClick: ( event ) =>
		onPick( pageTargetAt( host, event.clientX, event.clientY ), pointOf( event ) ),
	onLeave: ( event ) => ( onLeave ?? ( () => onHover( null, pointOf( event ) ) ) )()
} );
