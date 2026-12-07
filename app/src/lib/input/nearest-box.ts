/**
 * The box nearest another one: where focus goes when the focused element disappears, and which
 * element takes focus back when the user returns to a page. Pure geometry, on plain boxes.
 * @module
 */

/** A box, in any one coordinate space. */
export interface Box {
	readonly left: number;
	readonly top: number;
	readonly right: number;
	readonly bottom: number;
}

/** The gap between `first` and `second`: 0 when they touch or overlap. */
function gap(first: Box, second: Box): number {
	const horizontal = Math.max(0, first.left - second.right, second.left - first.right);
	const vertical = Math.max(0, first.top - second.bottom, second.top - first.bottom);
	return Math.hypot(horizontal, vertical);
}

/** The distance between the centres of `first` and `second`. */
function centreDistance(first: Box, second: Box): number {
	return Math.hypot(
		(first.left + first.right - second.left - second.right) / 2,
		(first.top + first.bottom - second.top - second.bottom) / 2
	);
}

/**
 * The item whose box is nearest `target`: the smallest gap between the boxes, then the closest
 * centres among boxes that touch it alike. `undefined` when there are no items.
 */
export function nearestItem<Item>(
	target: Box,
	items: Iterable<Item>,
	boxOf: (item: Item) => Box
): Item | undefined {
	let nearest: { item: Item; gap: number; centre: number } | undefined;
	for (const item of items) {
		const box = boxOf(item);
		const candidate = { item, gap: gap(target, box), centre: centreDistance(target, box) };
		if (
			nearest === undefined ||
			candidate.gap < nearest.gap ||
			(candidate.gap === nearest.gap && candidate.centre < nearest.centre)
		) {
			nearest = candidate;
		}
	}
	return nearest?.item;
}
