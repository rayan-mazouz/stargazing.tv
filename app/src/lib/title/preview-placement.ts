/**
 * Where the title preview goes on screen, from its card's box, whatever opened it (the pointer
 * or focus): beside its card, or above or below it, and never over it, so the card stays in
 * view (WCAG 2.4.11); when no side has room, the preview doesn't show. The pointer crosses the
 * gap to the preview within the moment the preview stays after it leaves the card.
 * @module
 */

/** A box in the viewport's coordinates, as `getBoundingClientRect` gives it. */
export interface Box {
	readonly left: number;
	readonly top: number;
	readonly right: number;
	readonly bottom: number;
	readonly width: number;
}

/** The size of the viewport. */
export interface Viewport {
	readonly width: number;
	readonly height: number;
}

/** Where the preview is drawn, in the viewport's coordinates. */
export interface Placement {
	readonly left: number;
	readonly top: number;
	readonly width: number;
}

/** The margin the preview keeps from the window's edges. */
export const EDGE_PX = 12;

/** The space between a card and its preview. */
export const GAP_PX = 12;

function clamp(value: number, minimum: number, maximum: number): number {
	return Math.min(Math.max(value, minimum), Math.max(maximum, minimum));
}

/** The width of the preview of the card at `anchor`: about twice the card's, within limits. */
export function previewWidth(anchor: Box, viewport: Viewport): number {
	return Math.min(Math.max(anchor.width * 2, 288), 352, viewport.width - 2 * EDGE_PX);
}

/**
 * The placement of a preview `height` pixels tall (0 before it is measured) for the card at
 * `anchor`; `undefined` when no side of the card has room.
 */
export function previewPlacement(
	anchor: Box,
	height: number,
	viewport: Viewport
): Placement | undefined {
	const width = previewWidth(anchor, viewport);
	const lowestTop = viewport.height - height - EDGE_PX;
	const centred = clamp(
		anchor.left + anchor.width / 2 - width / 2,
		EDGE_PX,
		viewport.width - width - EDGE_PX
	);
	const besideTop = clamp(anchor.top, EDGE_PX, lowestTop);
	const right = anchor.right + GAP_PX;
	if (right + width <= viewport.width - EDGE_PX) return { width, left: right, top: besideTop };
	const left = anchor.left - GAP_PX - width;
	if (left >= EDGE_PX) return { width, left, top: besideTop };
	const below = anchor.bottom + GAP_PX;
	if (below <= lowestTop) return { width, left: centred, top: below };
	const above = anchor.top - GAP_PX - height;
	if (above >= EDGE_PX) return { width, left: centred, top: above };
	return undefined;
}
