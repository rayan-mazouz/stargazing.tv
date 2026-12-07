/**
 * An attachment that calls back when its element comes near the screen, through
 * `IntersectionObserver`s: what makes a list load its next page as the user reaches its end, and a
 * row below the fold load its first page as it scrolls into view. Focus moving onto the last
 * items scrolls them into view, so it works with a keyboard, a remote or a controller too.
 * @module
 */

import type { Attachment } from 'svelte/attachments';

/** How close an element must come, as an `IntersectionObserver` root margin. */
export interface Nearness {
	/** The margin around the viewport, or around the scrolling row. */
	readonly margin: string;
	/**
	 * Measure against the closest ancestor marked `data-scroll-row` rather than the viewport, while
	 * that row itself is within {@link SCREEN_MARGIN} of the viewport.
	 */
	readonly withinRow?: boolean;
}

/** How close to the viewport an element (or its row) must come: a screenful ahead, or so. */
export const SCREEN_MARGIN = '600px 0px';

/** Observes `target` against `root` (the viewport when `null`), reporting whether it is near. */
function observe(
	target: Element,
	root: Element | null,
	margin: string,
	report: (near: boolean) => void
): IntersectionObserver {
	const observer = new IntersectionObserver(
		(entries) => {
			const latest = entries.at(-1);
			if (latest !== undefined) report(latest.isIntersecting);
		},
		{ root, rootMargin: margin }
	);
	observer.observe(target);
	return observer;
}

/** Calls `callback` each time the element comes within `nearness` of the screen. */
export function whenNear(
	callback: () => void,
	nearness: Nearness = { margin: SCREEN_MARGIN }
): Attachment<HTMLElement> {
	return (element) => {
		const row = nearness.withinRow === true ? element.closest('[data-scroll-row]') : null;
		if (row === null) {
			const observer = observe(element, null, nearness.margin, (near) => {
				if (near) callback();
			});
			return () => {
				observer.disconnect();
			};
		}
		// A row measures its own scrolling only: an element at the start of a row far below the
		// fold is "near" within it, so the row itself must also be near the screen.
		let nearInRow = false;
		let rowNearScreen = false;
		const inRow = observe(element, row, nearness.margin, (near) => {
			nearInRow = near;
			if (nearInRow && rowNearScreen) callback();
		});
		const onScreen = observe(row, null, SCREEN_MARGIN, (near) => {
			rowNearScreen = near;
			if (nearInRow && rowNearScreen) callback();
		});
		return () => {
			inRow.disconnect();
			onScreen.disconnect();
		};
	};
}
